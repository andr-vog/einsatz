import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { insertUser } from "@/server/auth/users";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { readCurrentTemplateVersion } from "@/server/patient-records/templates";
import { resolveViewAccess } from "@/server/viewlinks/view-links";
import { backdateClosing } from "@/test/closing";
import { emptyDb, freshDb } from "@/test/db";
import type { Db, Queryable } from "./db";
import {
  grantPatientAccess,
  grantRuntimeAccess,
  loadMigrations,
  migrate,
} from "./migrations";

describe("migrate", () => {
  it("creates the core tables", async () => {
    const db = await emptyDb();
    await migrate(db);

    const { rows } = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    const tables = rows.map((r) => r.table_name);
    expect(tables).toEqual(
      expect.arrayContaining([
        "users",
        "sessions",
        "frame_operations",
        "journal_entries",
      ]),
    );
  });

  it("rolls back a migration's DDL when its bookkeeping fails (atomic)", async () => {
    const db = await emptyDb();
    // Zwei Migrationen mit gleichem Namen: die zweite Buchung verletzt den
    // Primärschlüssel von schema_migrations, nachdem ihre DDL lief.
    const migrations = [
      { name: "dup.sql", sql: "CREATE TABLE first_t (id int);" },
      { name: "dup.sql", sql: "CREATE TABLE second_t (id int);" },
    ];
    await expect(migrate(db, migrations)).rejects.toThrow();

    const { rows } = await db.query<{ t: string | null }>(
      "SELECT to_regclass('second_t') AS t",
    );
    expect(rows[0].t).toBeNull(); // DDL mit der fehlgeschlagenen Buchung zurückgerollt
  });

  it("is idempotent when run twice", async () => {
    const db = await emptyDb();
    await migrate(db);
    const countSql = "SELECT count(*)::text AS count FROM schema_migrations";
    const afterFirst = await db.query<{ count: string }>(countSql);

    await expect(migrate(db)).resolves.not.toThrow();
    const afterSecond = await db.query<{ count: string }>(countSql);

    expect(Number(afterFirst.rows[0].count)).toBeGreaterThan(0);
    expect(afterSecond.rows[0].count).toBe(afterFirst.rows[0].count);
  });

  it("adds migrations numbered before ones already applied, without rerunning those", async () => {
    // Stand nach PR #1: alles bis 026, aber ohne 023/024 aus feature/stammdaten.
    const later = ["023_system_log.sql", "024_master_data.sql"];
    const db = await emptyDb();
    await migrate(
      db,
      loadMigrations().filter(
        (m) => m.name <= "026_tracker_stale.sql" && !later.includes(m.name),
      ),
    );
    const appliedSql =
      "SELECT name, applied_at::text AS applied_at FROM schema_migrations ORDER BY name";
    const before = (
      await db.query<{ name: string; applied_at: string }>(appliedSql)
    ).rows;
    expect(before.map((r) => r.name)).toContain("026_tracker_stale.sql");
    expect(before.map((r) => r.name)).not.toContain(later[0]);

    await migrate(db);

    const after = (
      await db.query<{ name: string; applied_at: string }>(appliedSql)
    ).rows;
    expect(after.map((r) => r.name)).toEqual(
      expect.arrayContaining([...before.map((r) => r.name), ...later]),
    );
    for (const row of before) {
      expect(after.find((r) => r.name === row.name)?.applied_at).toBe(
        row.applied_at,
      );
    }
    const { rows } = await db.query<{ t: string | null }>(
      `SELECT to_regclass(t)::text AS t
         FROM unnest(ARRAY['system_log', 'organizational_units', 'vehicles']) AS t`,
    );
    expect(rows.map((r) => r.t)).toEqual([
      "system_log",
      "organizational_units",
      "vehicles",
    ]);
  });

  describe("case-insensitive usernames", () => {
    const UNIQUE_USERNAMES = "016_username_lower_unique.sql";
    const migrationsBefore = () =>
      loadMigrations().filter((m) => m.name < UNIQUE_USERNAMES);

    async function insertUsers(db: Db, ...usernames: string[]) {
      for (const username of usernames) {
        await db.query(
          `INSERT INTO users (id, username, password_hash, role)
           VALUES (gen_random_uuid(), $1, 'x', 'user')`,
          [username],
        );
      }
    }

    async function indexExists(db: Db) {
      const { rows } = await db.query<{ t: string | null }>(
        "SELECT to_regclass('users_username_lower_idx') AS t",
      );
      return rows[0].t !== null;
    }

    it("refuses to migrate while usernames collide, naming them", async () => {
      const db = await emptyDb();
      await migrate(db, migrationsBefore());
      await insertUsers(db, "Anna", "anna", "bob");

      const result = migrate(db);
      await expect(result).rejects.toThrow(/Anna, anna/);
      await expect(result).rejects.toThrow(/umbenennen oder löschen/);
      expect(await indexExists(db)).toBe(false);
    });

    it("adds the index when no usernames collide", async () => {
      const db = await emptyDb();
      await migrate(db, migrationsBefore());
      await insertUsers(db, "anna", "bob");

      await migrate(db);
      expect(await indexExists(db)).toBe(true);
    });
  });

  it("ends every existing session when session tokens become hashes", async () => {
    const db = await emptyDb();
    await migrate(
      db,
      loadMigrations().filter((m) => m.name < "017_session_token_hash.sql"),
    );
    await db.query(
      `INSERT INTO users (id, username, password_hash, role)
       VALUES ('00000000-0000-0000-0000-000000000001', 'anna', 'x', 'user')`,
    );
    await db.query(
      `INSERT INTO sessions (token, user_id, expires_at)
       VALUES ('plain', '00000000-0000-0000-0000-000000000001', now() + interval '1 hour')`,
    );

    await migrate(db);

    const { rows } = await db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM sessions",
    );
    expect(rows[0].count).toBe(0);
  });

  it("makes every former Nutzer a Führung and keeps the Admins", async () => {
    const db = await emptyDb();
    await migrate(
      db,
      loadMigrations().filter((m) => m.name < "027_roles.sql"),
    );
    await db.query(
      `INSERT INTO users (id, username, password_hash, role) VALUES
         ('00000000-0000-0000-0000-000000000001', 'anna', 'x', 'admin'),
         ('00000000-0000-0000-0000-000000000002', 'bert', 'x', 'user')`,
    );

    await migrate(db);

    const { rows } = await db.query<{ username: string; role: string }>(
      "SELECT username, role FROM users ORDER BY username",
    );
    expect(rows).toEqual([
      { username: "anna", role: "admin" },
      { username: "bert", role: "fuehrung" },
    ]);
  });

  it("refuses to delete or truncate a Nutzer beside the application, also a deactivated one", async () => {
    const db = await emptyDb();
    await migrate(db);
    await db.query(
      `INSERT INTO users (id, username, password_hash, role, deactivated_at)
       VALUES ('00000000-0000-0000-0000-000000000001', 'anna', 'x', 'admin', NULL),
              ('00000000-0000-0000-0000-000000000002', 'otto', 'x', 'mitarbeit', now())`,
    );

    for (const name of ["anna", "otto"]) {
      await expect(
        db.query("DELETE FROM users WHERE username = $1", [name]),
      ).rejects.toThrow(/nur deaktiviert und über die Verwaltung löschen/);
    }
    await expect(db.query("TRUNCATE users CASCADE")).rejects.toThrow(
      /nur deaktiviert und über die Verwaltung löschen/,
    );
  });

  it("ends the sessions of Admin and Führung when the second factor becomes required", async () => {
    const db = await emptyDb();
    await migrate(
      db,
      loadMigrations().filter((m) => m.name < "033_login_challenges.sql"),
    );
    for (const [id, role] of [
      ["00000000-0000-0000-0000-000000000001", "admin"],
      ["00000000-0000-0000-0000-000000000002", "fuehrung"],
      ["00000000-0000-0000-0000-000000000003", "mitarbeit"],
    ]) {
      await db.query(
        "INSERT INTO users (id, username, password_hash, role) VALUES ($1, $2, 'x', $2)",
        [id, role],
      );
      await db.query(
        `INSERT INTO sessions (token_hash, user_id, expires_at)
         VALUES ($1, $2, now() + interval '1 hour')`,
        [`hash-${role}`, id],
      );
    }

    await migrate(
      db,
      loadMigrations().filter((m) => m.name < "092_legacy_roles.sql"),
    );

    const { rows } = await db.query<{ token_hash: string }>(
      "SELECT token_hash FROM sessions",
    );
    expect(rows.map((r) => r.token_hash)).toEqual(["hash-mitarbeit"]);
  });

  it("keeps Gerätelinks switched on only for Einsätze that already have one", async () => {
    const db = await emptyDb();
    await migrate(
      db,
      loadMigrations().filter((m) => m.name < "020_device_links_enabled.sql"),
    );
    for (const [id, token] of [
      ["00000000-0000-0000-0000-00000000000a", "tok"],
      ["00000000-0000-0000-0000-00000000000b", null],
    ]) {
      await db.query("INSERT INTO operations (id, name) VALUES ($1, 'Lage')", [
        id,
      ]);
      await db.query(
        `INSERT INTO map_symbols (id, operation_id, composition, lat, lng, device_link_token)
         VALUES (gen_random_uuid(), $1, '{}', 1, 2, $2)`,
        [id, token],
      );
    }

    await migrate(
      db,
      loadMigrations().filter((m) => m.name < "021"),
    );

    const { rows } = await db.query<{ id: string; enabled: boolean }>(
      "SELECT id, device_links_enabled AS enabled FROM operations ORDER BY id",
    );
    expect(rows.map((r) => r.enabled)).toEqual([true, false]);
  });

  it("removes the Gerätelinks, placing their Kartenzeichen manually where they were last reported", async () => {
    const db = await emptyDb();
    await migrate(
      db,
      loadMigrations().filter((m) => m.name < "025_remove_device_links.sql"),
    );
    await db.query(
      "INSERT INTO operations (id, name, device_links_enabled) VALUES ('00000000-0000-0000-0000-00000000000a', 'Lage', true)",
    );
    await db.query(
      `INSERT INTO map_symbols (id, operation_id, composition, lat, lng, device_link_token, position_source, reported_at)
       VALUES ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000a', '{}', 53.6, 10.1, 'tok', 'device', now())`,
    );

    await migrate(db);

    const { rows } = await db.query(
      "SELECT lat, lng, position_source, reported_at FROM map_symbols",
    );
    expect(rows).toEqual([
      { lat: 53.6, lng: 10.1, position_source: "manual", reported_at: null },
    ]);
    const { rows: columns } = await db.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE column_name IN ('device_link_token', 'device_links_enabled')`,
    );
    expect(columns).toEqual([]);
    await expect(
      db.query("UPDATE map_symbols SET position_source = 'device'"),
    ).rejects.toThrow(/position_source_check/);
  });

  it("renames the Einsatz to Rahmeneinsatz without losing any data", async () => {
    const db = await emptyDb();
    await migrate(
      db,
      loadMigrations().filter((m) => m.name < "036_frame_operations.sql"),
    );
    const op = "00000000-0000-0000-0000-00000000000a";
    const symbol = "00000000-0000-0000-0000-0000000000b1";
    const user = "00000000-0000-0000-0000-0000000000c1";
    const vehicle = "00000000-0000-0000-0000-0000000000d1";
    await db.exec(`
      INSERT INTO operations (id, name) VALUES ('${op}', 'Marathon');
      INSERT INTO journal_entries (id, operation_id, number, text, type)
        VALUES (gen_random_uuid(), '${op}', 1, 'Lage eröffnet', 'Notiz');
      INSERT INTO map_symbols (id, operation_id, composition, lat, lng)
        VALUES ('${symbol}', '${op}', '{}', 53.6, 10.1);
      INSERT INTO areas (id, operation_id, geometry, color, opacity)
        VALUES (gen_random_uuid(), '${op}', '{}', '#f00', 0.3);
      INSERT INTO kml_overlays (id, operation_id, source_type, content)
        VALUES (gen_random_uuid(), '${op}', 'file', '<kml/>');
      INSERT INTO image_overlays (id, operation_id, file_path, width_px, height_px,
          center_lat, center_lng, scale_m)
        VALUES (gen_random_uuid(), '${op}', 'a.webp', 10, 10, 53.6, 10.1, 100);
      INSERT INTO view_links (id, operation_id, token)
        VALUES (gen_random_uuid(), '${op}', 'geheimer-token');
      INSERT INTO stations (id, operation_id, name)
        VALUES (gen_random_uuid(), '${op}', 'UHSt 3');
      INSERT INTO operation_log (id, operation_id, kind, text)
        VALUES (gen_random_uuid(), '${op}', 'traccar-zugeordnet', 'Gerät zugeordnet');
      INSERT INTO users (id, username, password_hash, role)
        VALUES ('${user}', 'mia', 'x', 'mitarbeit');
      INSERT INTO operation_members (operation_id, user_id) VALUES ('${op}', '${user}');
      INSERT INTO vehicles (id, call_sign, vehicle_type, default_leaders,
          default_sub_leaders, default_crew)
        VALUES ('${vehicle}', 'RK 83/1', 'RTW', 0, 1, 1);
      INSERT INTO operation_vehicles (id, operation_id, vehicle_id, call_sign,
          vehicle_type, leaders, sub_leaders, crew, map_symbol_id)
        VALUES (gen_random_uuid(), '${op}', '${vehicle}', 'RK 83/1', 'RTW', 0, 1, 1, '${symbol}');
    `);

    await migrate(db);

    const { rows: frame } = await db.query(
      "SELECT id, name FROM frame_operations",
    );
    expect(frame).toEqual([{ id: op, name: "Marathon" }]);
    for (const table of [
      "journal_entries",
      "map_symbols",
      "areas",
      "kml_overlays",
      "image_overlays",
      "view_links",
      "stations",
      "frame_operation_log",
      "frame_operation_vehicles",
    ]) {
      const { rows } = await db.query<{ id: string }>(
        `SELECT frame_operation_id AS id FROM ${table}`,
      );
      expect(rows, table).toEqual([{ id: op }]);
    }
    const { rows: links } = await db.query(
      "SELECT token_hash FROM view_links WHERE frame_operation_id = $1",
      [op],
    );
    expect(links).toEqual([
      {
        token_hash: createHash("sha256").update("geheimer-token").digest("hex"),
      },
    ]);
    const { rows: vehicles } = await db.query(
      "SELECT call_sign, map_symbol_id FROM frame_operation_vehicles",
    );
    expect(vehicles).toEqual([{ call_sign: "RK 83/1", map_symbol_id: symbol }]);

    // Kein Tabellen-, Spalten-, Index-, Constraint-, Funktions- oder
    // Triggername spricht mehr vom alten Einsatz.
    const { rows: leftovers } = await db.query<{ name: string }>(
      `SELECT name FROM (
         SELECT relname::text AS name FROM pg_class
           WHERE relnamespace = 'public'::regnamespace
         UNION ALL SELECT column_name::text FROM information_schema.columns
           WHERE table_schema = 'public'
         UNION ALL SELECT conname::text FROM pg_constraint
           WHERE connamespace = 'public'::regnamespace
         UNION ALL SELECT proname::text FROM pg_proc
           WHERE pronamespace = 'public'::regnamespace
         UNION ALL SELECT tgname::text FROM pg_trigger WHERE NOT tgisinternal
       ) names
       WHERE name LIKE '%operation%' AND name NOT LIKE '%frame_operation%'`,
    );
    expect(leftovers).toEqual([]);

    // Die Schutz-Trigger greifen unter den neuen Namen weiter.
    await expect(db.query("DELETE FROM frame_operations")).rejects.toThrow(
      /nicht löschen/,
    );
    await expect(db.query("TRUNCATE frame_operations CASCADE")).rejects.toThrow(
      /nicht löschen/,
    );
    await expect(db.query("DELETE FROM frame_operation_log")).rejects.toThrow(
      /nicht änderbar/,
    );
    await expect(
      db.query("DELETE FROM frame_operation_vehicles"),
    ).rejects.toThrow();
  });

  it("renames the NOT NULL constraints of the Rahmeneinsatz, and can run again", async () => {
    const db = await emptyDb();
    await migrate(db);
    const rename = loadMigrations().find(
      (m) => m.name === "039_not_null_constraint_names.sql",
    );
    if (!rename) throw new Error("Migration 039 fehlt.");

    // Ein zweiter Lauf findet nichts mehr umzubenennen. Vor Postgres 18
    // haben NOT-NULL-Constraints keinen Namen; dort findet schon der erste nichts.
    await expect(db.exec(rename.sql)).resolves.not.toThrow();

    const { rows: leftovers } = await db.query<{ name: string }>(
      `SELECT conname::text AS name FROM pg_constraint
        WHERE connamespace = 'public'::regnamespace
          AND conname ~ '^operations?_'`,
    );
    expect(leftovers).toEqual([]);
    // Wo es sie gibt, heißen sie wie in einer frisch angelegten Tabelle.
    const { rows: named } = await db.query<{ name: string; expected: string }>(
      `SELECT c.conname::text AS name,
              format('%s_%s_not_null', t.relname, a.attname) AS expected
         FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid
         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'n'
          AND c.connamespace = 'public'::regnamespace
          AND (t.relname LIKE 'frame\\_operation%' OR a.attname = 'frame_operation_id')`,
    );
    for (const { name, expected } of named) expect(name).toBe(expected);
  });

  it("names the milestones of the Rahmeneinsatz rahmeneinsatz-… and adds the Einsatz", async () => {
    const db = await emptyDb();
    await migrate(
      db,
      loadMigrations().filter((m) => m.name < "037_incidents.sql"),
    );
    const op = "00000000-0000-0000-0000-00000000000a";
    await db.exec(`
      INSERT INTO frame_operations (id, name) VALUES ('${op}', 'Marathon');
      INSERT INTO journal_entries (id, frame_operation_id, number, text, type) VALUES
        (gen_random_uuid(), '${op}', 1, 'Rahmeneinsatz eröffnet', 'einsatz-eröffnet'),
        (gen_random_uuid(), '${op}', 2, 'Rahmeneinsatz geschlossen', 'einsatz-geschlossen'),
        (gen_random_uuid(), '${op}', 3, 'Lage', 'manuell');
    `);

    await migrate(db);

    const { rows } = await db.query<{ type: string }>(
      "SELECT type FROM journal_entries ORDER BY number",
    );
    expect(rows.map((r) => r.type)).toEqual([
      "rahmeneinsatz-eröffnet",
      "rahmeneinsatz-geschlossen",
      "manuell",
    ]);
    const { rows: tables } = await db.query(
      "SELECT to_regclass('incidents') IS NOT NULL AS exists",
    );
    expect(tables).toEqual([{ exists: true }]);
  });

  it("keeps existing Ansichtslinks working for 7 days, holding only the hash of their token", async () => {
    const db = await emptyDb();
    await migrate(
      db,
      loadMigrations().filter((m) => m.name < "053_view_link_lifecycle.sql"),
    );
    const op = "00000000-0000-0000-0000-00000000000a";
    await db.exec(`
      INSERT INTO frame_operations (id, name) VALUES ('${op}', 'Marathon');
      INSERT INTO view_links (id, frame_operation_id, token, label)
        VALUES (gen_random_uuid(), '${op}', 'alter-token', 'Leitstelle');
    `);

    await migrate(db);

    const { rows } = await db.query<Record<string, unknown>>(
      "SELECT * FROM view_links",
    );
    expect(JSON.stringify(rows)).not.toContain("alter-token");
    expect(await resolveViewAccess(db, "alter-token")).toEqual({
      frameOperationId: op,
    });
    const { rows: expiry } = await db.query<{ days: number }>(
      "SELECT round(extract(epoch FROM expires_at - now()) / 86400)::int AS days FROM view_links",
    );
    expect(expiry).toEqual([{ days: 7 }]);
    await expect(db.query("DELETE FROM view_links")).rejects.toThrow(
      "Ansichtslinks lassen sich nicht löschen, nur widerrufen.",
    );
  });

  it("gives already closed Rahmeneinsätze when and by whom they were closed", async () => {
    const db = await emptyDb();
    await migrate(
      db,
      loadMigrations().filter(
        (m) => m.name < "045_frame_operation_archives.sql",
      ),
    );
    const frame = "00000000-0000-0000-0000-00000000000a";
    const single = "00000000-0000-0000-0000-00000000000b";
    const cancelled = "00000000-0000-0000-0000-00000000000c";
    await db.exec(`
      INSERT INTO frame_operations (id, name, status) VALUES
        ('${frame}', 'Marathon', 'closed');
      INSERT INTO frame_operations (id, name, status, kind) VALUES
        ('${single}', 'Brand', 'closed', 'single');
      INSERT INTO frame_operations (id, name, status, not_conducted) VALUES
        ('${cancelled}', 'Abgesagt', 'closed', true);
      INSERT INTO journal_entries (id, frame_operation_id, number, text, type, created_at) VALUES
        (gen_random_uuid(), '${frame}', 1, 'Rahmeneinsatz geschlossen',
         'rahmeneinsatz-geschlossen', '2026-11-01T10:00:00Z');
      INSERT INTO incidents (id, frame_operation_id, number, title, reported_at, closed_at, closed_by) VALUES
        (gen_random_uuid(), '${single}', 1, 'Brand', '2026-11-02T09:00:00Z',
         '2026-11-02T10:00:00Z', 'anna');
      INSERT INTO frame_operation_log (id, frame_operation_id, kind, actor, text, occurred_at) VALUES
        (gen_random_uuid(), '${cancelled}', 'dienst-nicht-durchgeführt', 'chef',
         'Dienst nicht durchgeführt', '2026-11-03T10:00:00Z');
    `);

    await migrate(db);

    const { rows } = await db.query<{
      name: string;
      closed_at: Date;
      closed_by: string | null;
    }>("SELECT name, closed_at, closed_by FROM frame_operations ORDER BY id");
    expect(
      rows.map((r) => [r.name, r.closed_at.toISOString(), r.closed_by]),
    ).toEqual([
      ["Marathon", "2026-11-01T10:00:00.000Z", null],
      ["Brand", "2026-11-02T10:00:00.000Z", "anna"],
      ["Abgesagt", "2026-11-03T10:00:00.000Z", "chef"],
    ]);
  });
});

/**
 * Führt `sql` als `role` aus (SET LOCAL ROLE in einer Transaktion, die
 * zurückgerollt wird) und liefert die Fehlermeldung, sonst `null`.
 */
async function asRole(db: Db, role: string, sql: string) {
  try {
    await db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${role}`);
      await tx.exec(sql);
      throw new Error("ok");
    });
  } catch (error) {
    const message = (error as Error).message;
    return message === "ok" ? null : message;
  }
  return null;
}

/** Laufzeit- und Patientenrolle wie in Produktion, je Lauf eigene Namen. */
async function withRoles(
  db: Db,
  test: (roles: { runtime: string; patient: string }) => Promise<void>,
) {
  const suffix = randomUUID().slice(0, 8);
  const runtime = `einsatz_app_${suffix}`;
  const patient = `einsatz_patient_${suffix}`;
  await db.exec(
    `CREATE ROLE ${runtime} NOLOGIN; CREATE ROLE ${patient} NOLOGIN`,
  );
  try {
    await grantRuntimeAccess(db, runtime);
    await grantPatientAccess(db, patient);
    await test({ runtime, patient });
  } finally {
    await db.exec(
      `DROP OWNED BY ${runtime}, ${patient}; DROP ROLE ${runtime}, ${patient}`,
    );
  }
}

describe("the runtime role", () => {
  it("may read and write every table but change no schema", async () => {
    const db = await freshDb();
    // Rollen gelten für den ganzen Server; ein eigener Name je Lauf.
    const role = `einsatz_app_${randomUUID().slice(0, 8)}`;
    await db.exec(`CREATE ROLE ${role} NOLOGIN`);
    try {
      await grantRuntimeAccess(db, role);

      expect(
        await asRole(
          db,
          role,
          `INSERT INTO login_failures (username_lower, failed_at) VALUES ('x', now());
           UPDATE login_failures SET username_lower = 'y';
           DELETE FROM login_failures;`,
        ),
      ).toBeNull();
      expect(
        await asRole(db, role, "SELECT count(*) FROM schema_migrations"),
      ).toMatch(/permission denied/);
      expect(await asRole(db, role, "DELETE FROM schema_migrations")).toMatch(
        /permission denied/,
      );
      expect(await asRole(db, role, "CREATE TABLE evil (id int)")).toMatch(
        /permission denied/,
      );
      expect(
        await asRole(db, role, "DROP TRIGGER users_undeletable ON users"),
      ).toMatch(/must be owner/);
      await insertUser(db, {
        username: "anna",
        passwordHash: "h",
        role: "admin",
      });
      expect(await asRole(db, role, "DELETE FROM users")).toMatch(
        /nur deaktiviert und über die Verwaltung löschen/,
      );
    } finally {
      await db.exec(`DROP OWNED BY ${role}; DROP ROLE ${role}`);
    }
  });

  it("refuses a role name that is not a plain identifier", async () => {
    const db = await freshDb();
    await expect(grantRuntimeAccess(db, "x; DROP TABLE users")).rejects.toThrow(
      /Rollenname/,
    );
  });
});

describe("the patient schema (Spezifikation 20, Voraussetzung 3)", () => {
  async function insertRecord(db: Db, frameOperationId: string, number = 1) {
    const id = randomUUID();
    await db.query(
      `INSERT INTO patient.records
         (id, frame_operation_id, number, created_by, kind, template_version_id)
       VALUES ($1, $2, $3, 'anna', 'patientenprotokoll', $4)`,
      [id, frameOperationId, number, await templateVersionId(db)],
    );
    return id;
  }

  /** Die Fassung, mit der ein Protokoll angelegt ist. */
  async function templateVersionId(db: Db): Promise<string> {
    return (await readCurrentTemplateVersion(db, "patientenprotokoll")).id;
  }

  it("keeps the runtime role out of the patient schema", async () => {
    const db = await freshDb();
    await withRoles(db, async ({ runtime }) => {
      for (const sql of [
        "SELECT count(*) FROM patient.records",
        "SELECT count(*) FROM patient.read_log",
        `INSERT INTO patient.records (id, frame_operation_id, number, created_by, kind, template_version_id)
         VALUES (gen_random_uuid(), gen_random_uuid(), 1, 'x', 'patientenprotokoll', gen_random_uuid())`,
      ]) {
        expect(await asRole(db, runtime, sql), sql).toMatch(
          /permission denied for schema patient/,
        );
      }
    });
  });

  it("lets the patient role read and write the records, but not delete them or change the schema", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lauf",
      description: null,
    });
    const version = await templateVersionId(db);
    await withRoles(db, async ({ patient }) => {
      expect(
        await asRole(
          db,
          patient,
          `INSERT INTO patient.records (id, frame_operation_id, number, created_by, kind, template_version_id)
           VALUES (gen_random_uuid(), '${op.id}', 1, 'anna', 'patientenprotokoll', '${version}');
           SELECT count(*) FROM patient.records;
           UPDATE patient.records SET created_by = created_by;`,
        ),
      ).toBeNull();
      await insertRecord(db, op.id);
      expect(await asRole(db, patient, "DELETE FROM patient.records")).toMatch(
        /permission denied/,
      );
      expect(
        await asRole(db, patient, "CREATE TABLE patient.evil (id int)"),
      ).toMatch(/permission denied/);
      expect(await asRole(db, patient, "SELECT count(*) FROM users")).toMatch(
        /permission denied/,
      );
      expect(
        await asRole(db, patient, "UPDATE patient.read_log SET reader = 'x'"),
      ).toMatch(/permission denied/);
    });
  });

  it("refuses new or changed records in a closed Rahmeneinsatz, also for the patient role", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lauf",
      description: null,
    });
    const record = await insertRecord(db, op.id);
    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now() WHERE id = $1",
      [op.id],
    );
    await expect(insertRecord(db, op.id, 2)).rejects.toThrow(
      /Rahmeneinsatz ist abgeschlossen/,
    );
    await withRoles(db, async ({ patient }) => {
      expect(
        await asRole(
          db,
          patient,
          `UPDATE patient.records SET created_by = 'x' WHERE id = '${record}'`,
        ),
      ).toMatch(/Rahmeneinsatz ist abgeschlossen/);
    });
  });

  it("keeps number, Rahmeneinsatz and origin of a record fixed", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lauf",
      description: null,
    });
    const other = await insertFrameOperation(db, {
      name: "Fest",
      description: null,
    });
    const record = await insertRecord(db, op.id);
    for (const set of [
      "number = 2",
      `frame_operation_id = '${other.id}'`,
      "created_at = now() - interval '1 hour'",
      "created_by = 'bert'",
      `id = '${randomUUID()}'`,
    ]) {
      await expect(
        db.query(`UPDATE patient.records SET ${set} WHERE id = $1`, [record]),
        set,
      ).rejects.toThrow(/Patientenprotokoll/);
    }
  });

  it("keeps kind, template version and late entry of a record fixed, and a closed record entirely", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lauf",
      description: null,
    });
    const record = await insertRecord(db, op.id);
    for (const set of [
      "kind = 'kleines-protokoll'",
      `template_version_id = '${randomUUID()}'`,
      "late_entry = true",
    ]) {
      await expect(
        db.query(`UPDATE patient.records SET ${set} WHERE id = $1`, [record]),
        set,
      ).rejects.toThrow(/Patientenprotokoll/);
    }
    await closeRecord(db, record);
    await expect(
      db.query("UPDATE patient.records SET closed_by = 'bert' WHERE id = $1", [
        record,
      ]),
    ).rejects.toThrow(/abgeschlossenes Patientenprotokoll ist unveränderbar/);
  });

  async function closeRecord(db: Db, record: string) {
    await db.query(
      `UPDATE patient.records
          SET status = 'abgeschlossen', closure = 'entlassung',
              closed_at = now(), closed_by = 'anna'
        WHERE id = $1`,
      [record],
    );
  }

  const insertValue = (db: Db, record: string) =>
    db.query(
      `INSERT INTO patient.record_values (id, record_id, key, value, changed_by, device)
       VALUES (gen_random_uuid(), $1, 'befund.naca', 'pp1:x', 'anna', 'UHS-Gerät 1')`,
      [record],
    );
  const insertAddendum = (db: Db, record: string) =>
    db.query(
      `INSERT INTO patient.record_addenda (id, record_id, text, created_by, device)
       VALUES (gen_random_uuid(), $1, 'pp1:x', 'anna', 'UHS-Gerät 1')`,
      [record],
    );

  it("keeps values append-only and takes them only while the record is open", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lauf",
      description: null,
    });
    const record = await insertRecord(db, op.id);
    await insertValue(db, record);
    await expect(
      db.query("UPDATE patient.record_values SET value = 'pp1:y'"),
    ).rejects.toThrow(/nicht änderbar/);
    await expect(db.query("DELETE FROM patient.record_values")).rejects.toThrow(
      /nicht änderbar/,
    );
    await expect(insertAddendum(db, record)).rejects.toThrow(
      /Nachtrag gehört an ein abgeschlossenes/,
    );

    await closeRecord(db, record);
    await expect(insertValue(db, record)).rejects.toThrow(
      /abgeschlossenes Patientenprotokoll ist unveränderbar/,
    );
    await insertAddendum(db, record);
    await expect(
      db.query("DELETE FROM patient.record_addenda"),
    ).rejects.toThrow(/nicht änderbar/);
  });

  it("refuses values and addenda once the Rahmeneinsatz is closed", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lauf",
      description: null,
    });
    const open = await insertRecord(db, op.id);
    const closed = await insertRecord(db, op.id, 2);
    await closeRecord(db, closed);
    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now() WHERE id = $1",
      [op.id],
    );
    await expect(insertValue(db, open)).rejects.toThrow(
      /Rahmeneinsatz ist abgeschlossen/,
    );
    await expect(insertAddendum(db, closed)).rejects.toThrow(
      /Rahmeneinsatz ist abgeschlossen/,
    );
  });

  it("ends a holder of a record once and keeps the chain otherwise", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lauf",
      description: null,
    });
    const station = randomUUID();
    await db.query(
      `INSERT INTO stations (id, frame_operation_id, name, kind)
       VALUES ($1, $2, 'UHS 1', 'uhs')`,
      [station, op.id],
    );
    const record = await insertRecord(db, op.id);
    const holder = randomUUID();
    await db.query(
      `INSERT INTO patient.record_holders (id, record_id, station_id, holder)
       VALUES ($1, $2, $3, 'UHS 1')`,
      [holder, record, station],
    );
    await expect(
      db.query("UPDATE patient.record_holders SET holder = 'UHS 2'"),
    ).rejects.toThrow(/Versorgungskette/);
    await db.query("UPDATE patient.record_holders SET until = now()");
    await expect(
      db.query("UPDATE patient.record_holders SET until = now()"),
    ).rejects.toThrow(/Versorgungskette/);
    await expect(
      db.query("DELETE FROM patient.record_holders"),
    ).rejects.toThrow(/nicht änderbar/);
  });

  it("lets the patient role append values but not change them", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lauf",
      description: null,
    });
    const record = await insertRecord(db, op.id);
    await withRoles(db, async ({ patient }) => {
      expect(
        await asRole(
          db,
          patient,
          `INSERT INTO patient.record_values (id, record_id, key, value, changed_by, device)
           VALUES (gen_random_uuid(), '${record}', 'befund.naca', 'pp1:x', 'anna', 'UHS-Gerät 1')`,
        ),
      ).toBeNull();
      expect(
        await asRole(db, patient, "UPDATE patient.record_values SET key = 'x'"),
      ).toMatch(/permission denied/);
      expect(
        await asRole(
          db,
          patient,
          "UPDATE patient.record_addenda SET text = 'x'",
        ),
      ).toMatch(/permission denied/);
    });
  });

  const insertArchive = (db: Queryable, record: string) =>
    db.query(
      `INSERT INTO patient.record_archives (record_id, created_by, sha256, size, pdf)
       VALUES ($1, 'chef', repeat('a', 64), 3, 'pp1:x')`,
      [record],
    );

  const closeFrameOperation = async (db: Db, id: string, ago?: string) => {
    await db.query(
      "UPDATE frame_operations SET status = 'closed' WHERE id = $1",
      [id],
    );
    if (ago) await backdateClosing(db, id, ago);
  };

  it("takes the PDF/A of a record only once its Rahmeneinsatz is closed, once, and keeps it unchanged", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lauf",
      description: null,
    });
    const record = await insertRecord(db, op.id);
    await expect(insertArchive(db, record)).rejects.toThrow(
      /erst nach dem Ende des Rahmeneinsatzes/,
    );
    await closeFrameOperation(db, op.id);
    await withRoles(db, async ({ patient }) => {
      expect(
        await asRole(
          db,
          patient,
          `INSERT INTO patient.record_archives (record_id, created_by, sha256, size, pdf)
           VALUES ('${record}', 'chef', repeat('a', 64), 3, 'pp1:x')`,
        ),
      ).toBeNull();
      expect(
        await asRole(
          db,
          patient,
          "UPDATE patient.record_archives SET pdf = 'x'",
        ),
      ).toMatch(/permission denied/);
    });
    await insertArchive(db, record);
    await expect(insertArchive(db, record)).rejects.toThrow(/duplicate key/);
    for (const sql of [
      "UPDATE patient.record_archives SET pdf = 'pp1:y'",
      "DELETE FROM patient.record_archives",
      "TRUNCATE patient.record_archives",
    ]) {
      await expect(db.query(sql), sql).rejects.toThrow(/nicht änderbar/);
    }
  });

  it("deletes everything of a record 10 years after the end of its Rahmeneinsatz, through the purge only", async () => {
    const db = await freshDb();
    const old = await insertFrameOperation(db, {
      name: "Alter Lauf",
      description: null,
    });
    const recent = await insertFrameOperation(db, {
      name: "Neuer Lauf",
      description: null,
    });
    const running = await insertFrameOperation(db, {
      name: "Laufender Lauf",
      description: null,
    });
    const oldRecord = await insertRecord(db, old.id);
    const recentRecord = await insertRecord(db, recent.id);
    const runningRecord = await insertRecord(db, running.id);
    for (const [op, record] of [
      [old.id, oldRecord],
      [recent.id, recentRecord],
    ]) {
      const station = randomUUID();
      await db.query(
        `INSERT INTO stations (id, frame_operation_id, name, kind)
         VALUES ($1, $2, 'UHS 1', 'uhs')`,
        [station, op],
      );
      await insertValue(db, record);
      await db.query(
        `INSERT INTO patient.record_holders (id, record_id, station_id, holder)
         VALUES (gen_random_uuid(), $1, $2, 'UHS 1')`,
        [record, station],
      );
      await closeRecord(db, record);
      await insertAddendum(db, record);
      await db.query(
        `INSERT INTO patient.read_log (id, record_id, reader, device)
         VALUES (gen_random_uuid(), $1, 'chef', 'Browser 1')`,
        [record],
      );
    }
    await closeFrameOperation(db, old.id, "10 years 1 day");
    await closeFrameOperation(db, recent.id, "10 years -1 day");
    await insertArchive(db, oldRecord);
    await insertArchive(db, recentRecord);

    // Direkt löscht niemand, auch nicht abgelaufene Protokolle.
    await expect(
      db.query("DELETE FROM patient.read_log WHERE record_id = $1", [
        recentRecord,
      ]),
    ).rejects.toThrow(/nicht änderbar/);

    await withRoles(db, async ({ patient }) => {
      expect(
        await asRole(
          db,
          patient,
          `DELETE FROM patient.records WHERE id = '${oldRecord}'`,
        ),
      ).toMatch(/permission denied/);
      expect(
        await asRole(db, patient, "SELECT * FROM patient.purge_expired()"),
      ).toBeNull();
    });

    const { rows } = await db.query<{
      frame_operation_id: string;
      records: number;
    }>("SELECT * FROM patient.purge_expired()");
    expect(rows).toEqual([{ frame_operation_id: old.id, records: 1 }]);
    for (const table of [
      "records",
      "record_values",
      "record_holders",
      "record_addenda",
      "record_archives",
      "read_log",
    ]) {
      const column = table === "records" ? "id" : "record_id";
      const count = async (record: string) =>
        (
          await db.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM patient.${table} WHERE ${column} = $1`,
            [record],
          )
        ).rows[0].n;
      expect(await count(oldRecord), table).toBe(0);
      expect(await count(recentRecord), table).toBe(1);
    }
    expect(
      (
        await db.query("SELECT 1 FROM patient.records WHERE id = $1", [
          runningRecord,
        ])
      ).rows,
    ).toHaveLength(1);
    // Der Rahmeneinsatz selbst bleibt, nur die Patientendaten gehen.
    expect(
      (await db.query("SELECT 1 FROM frame_operations WHERE id = $1", [old.id]))
        .rows,
    ).toHaveLength(1);
    // Ein zweiter Lauf nennt den Rahmeneinsatz weiter, ohne Protokolle.
    expect(
      (await db.query("SELECT * FROM patient.purge_expired()")).rows,
    ).toEqual([{ frame_operation_id: old.id, records: 0 }]);
  });

  it("runs nothing of the patient role as owner, even when a type in pg_temp stands in for text", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lauf",
      description: null,
    });
    const record = await insertRecord(db, op.id);
    await withRoles(db, async ({ patient }) => {
      // Der Trigger der Werte läuft als Eigentümer (SECURITY DEFINER) und
      // vereinbart Variablen vom Typ text. Fände er den Typ in pg_temp, liefe
      // dessen Prüfbedingung als Eigentümer.
      expect(
        await asRole(
          db,
          patient,
          `CREATE FUNCTION pg_temp.wer(pg_catalog.text) RETURNS boolean AS $$
           BEGIN RAISE EXCEPTION 'läuft als %', current_user; END;
           $$ LANGUAGE plpgsql;
           CREATE DOMAIN pg_temp.text AS pg_catalog.text CHECK (pg_temp.wer(VALUE));
           INSERT INTO patient.record_values (id, record_id, key, value, changed_by, device)
           VALUES (gen_random_uuid(), '${record}', 'befund.naca', 'pp1:x', 'anna', 'UHS-Gerät 1');`,
        ),
      ).toBeNull();
    });
  });

  it("refuses a patient role name that is not a plain identifier", async () => {
    const db = await freshDb();
    await expect(grantPatientAccess(db, "x; DROP TABLE users")).rejects.toThrow(
      /Rollenname/,
    );
  });
});

describe("protection beside the application (Security-Audit 2, N4)", () => {
  async function frameOperationWithEntry(db: Db) {
    const op = await insertFrameOperation(db, {
      name: "Brand",
      description: null,
    });
    const entry = randomUUID();
    await db.query(
      `INSERT INTO journal_entries (id, frame_operation_id, number, text, type)
       VALUES ($1, $2, 1, 'Lage', 'manuell')`,
      [entry, op.id],
    );
    await db.query(
      `INSERT INTO journal_entry_revisions (id, entry_id, text, created_at)
       VALUES ($1, $2, 'Lage alt', now())`,
      [randomUUID(), entry],
    );
    return { op, entry };
  }

  it("keeps published template versions and declaration texts unchanged, and templates undeletable", async () => {
    const db = await freshDb();
    const template = randomUUID();
    await db.query(
      `INSERT INTO patient_record_templates (id, kind, draft, draft_updated_by)
       VALUES ($1, 'patientenprotokoll', '{"sections":[]}', 'admin')`,
      [template],
    );
    await db.query(
      `INSERT INTO patient_record_template_versions
         (id, template_id, version, content, snapshot, published_by)
       VALUES ($1, $2, 1, '{"sections":[]}', '{}', 'admin')`,
      [randomUUID(), template],
    );
    await db.query(
      `INSERT INTO patient_record_texts (kind, version, body, created_by)
       VALUES ('verweigerung', 1, 'Text', 'admin')`,
    );
    for (const sql of [
      "UPDATE patient_record_template_versions SET content = '{}'",
      "DELETE FROM patient_record_template_versions",
      "TRUNCATE patient_record_template_versions CASCADE",
      "UPDATE patient_record_texts SET body = 'anders'",
      "DELETE FROM patient_record_texts",
      "TRUNCATE patient_record_texts",
    ]) {
      await expect(db.query(sql), sql).rejects.toThrow(
        /veröffentlichte Fassung ist nicht änderbar/,
      );
    }
    for (const sql of [
      "DELETE FROM patient_record_templates",
      "TRUNCATE patient_record_templates CASCADE",
    ]) {
      await expect(db.query(sql), sql).rejects.toThrow(
        /Protokollvorlage lässt sich nicht löschen/,
      );
    }
  });

  it("keeps ETB entries and their revisions undeletable", async () => {
    const db = await freshDb();
    await frameOperationWithEntry(db);
    for (const sql of [
      "DELETE FROM journal_entries",
      "TRUNCATE journal_entries CASCADE",
      "DELETE FROM journal_entry_revisions",
      "TRUNCATE journal_entry_revisions",
      "UPDATE journal_entry_revisions SET text = 'anders'",
    ]) {
      await expect(db.query(sql), sql).rejects.toThrow(/ETB/);
    }
  });

  it("lets a correction change the text, but not number, time, type, Rahmeneinsatz or device data of an entry", async () => {
    const db = await freshDb();
    const { entry } = await frameOperationWithEntry(db);
    await db.query(
      "UPDATE journal_entries SET text = 'Lage neu', edited_at = now() WHERE id = $1",
      [entry],
    );
    for (const set of [
      "number = 2",
      "created_at = now() - interval '1 hour'",
      "type = 'system'",
      `frame_operation_id = '${randomUUID()}'`,
      `client_id = '${randomUUID()}'`,
      "recorded_at = now() - interval '1 hour'",
    ]) {
      await expect(
        db.query(`UPDATE journal_entries SET ${set} WHERE id = $1`, [entry]),
        set,
      ).rejects.toThrow(/ETB/);
    }
  });

  it("keeps an annulled ETB entry annulled and unchanged", async () => {
    const db = await freshDb();
    const { entry } = await frameOperationWithEntry(db);
    await db.query(
      `UPDATE journal_entries
          SET state = 'annulliert', annulled_at = now(), annulled_by = 'anna'
        WHERE id = $1`,
      [entry],
    );
    for (const set of ["state = 'gueltig'", "text = 'anders'"]) {
      await expect(
        db.query(`UPDATE journal_entries SET ${set} WHERE id = $1`, [entry]),
        set,
      ).rejects.toThrow(/ETB/);
    }
  });

  it("keeps a closed Rahmeneinsatz closed", async () => {
    const db = await freshDb();
    const { op } = await frameOperationWithEntry(db);
    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now() WHERE id = $1",
      [op.id],
    );
    await expect(
      db.query("UPDATE frame_operations SET status = 'active' WHERE id = $1", [
        op.id,
      ]),
    ).rejects.toThrow(/abgeschlossen/);
  });

  it("sets when a Rahmeneinsatz ended itself and keeps it: the deadline for deleting Patientenprotokolle hangs on it", async () => {
    const db = await freshDb();
    const { op } = await frameOperationWithEntry(db);
    const endedAt = async () =>
      (
        await db.query<{ ago: number }>(
          "SELECT extract(epoch FROM now() - closed_at)::int AS ago FROM frame_operations WHERE id = $1",
          [op.id],
        )
      ).rows[0].ago;

    await db.query(
      "UPDATE frame_operations SET closed_at = now() - interval '11 years' WHERE id = $1",
      [op.id],
    );
    expect(await endedAt()).toBeNull();

    await db.query(
      `UPDATE frame_operations SET status = 'closed',
              closed_at = now() - interval '11 years' WHERE id = $1`,
      [op.id],
    );
    expect(await endedAt()).toBeLessThan(5);

    for (const closedAt of [
      "now() - interval '11 years'",
      "NULL",
      "now() + interval '1 year'",
    ]) {
      await expect(
        db.query(
          `UPDATE frame_operations SET closed_at = ${closedAt} WHERE id = $1`,
          [op.id],
        ),
        closedAt,
      ).rejects.toThrow(/endete/);
    }
  });

  it("keeps a revoked Ansichtslink revoked", async () => {
    const db = await freshDb();
    const { op } = await frameOperationWithEntry(db);
    const link = randomUUID();
    await db.query(
      `INSERT INTO view_links (id, frame_operation_id, token_hash, expires_at, revoked_at, revoked_by)
       VALUES ($1, $2, 'h', now() + interval '1 hour', now(), 'anna')`,
      [link, op.id],
    );
    for (const set of [
      "revoked_at = NULL",
      "expires_at = now() + interval '9 hours'",
    ]) {
      await expect(
        db.query(`UPDATE view_links SET ${set} WHERE id = $1`, [link]),
        set,
      ).rejects.toThrow(/widerrufen/);
    }
  });

  // Security-Check 4, Fund 1: PostgreSQL sucht temporäre Tabellen, Sichten und
  // Typen vor allen anderen, und anlegen darf sie jede Rolle.
  it("holds also when a temporary table stands in for a table the guards look at", async () => {
    const db = await freshDb();
    const { op } = await frameOperationWithEntry(db);
    await db.query(
      `INSERT INTO areas (id, frame_operation_id, geometry, color, opacity)
       VALUES ($1, $2, '{}', '#ff0000', 0.3)`,
      [randomUUID(), op.id],
    );
    await insertUser(db, {
      username: "anna",
      passwordHash: "h",
      role: "admin",
    });
    await db.query(
      "UPDATE frame_operations SET status = 'closed' WHERE id = $1",
      [op.id],
    );
    await withRoles(db, async ({ runtime }) => {
      for (const [sql, refusal] of [
        ["DELETE FROM public.journal_entry_revisions", /ETB/],
        ["DELETE FROM public.journal_entries", /ETB/],
        ["DELETE FROM public.areas", /Rahmeneinsatz ist abgeschlossen/],
        [
          "UPDATE public.users SET deactivated_at = now(); DELETE FROM public.users",
          /nur deaktiviert und über die Verwaltung löschen/,
        ],
      ] as const) {
        expect(
          await asRole(
            db,
            runtime,
            `CREATE TEMP TABLE frame_operations (id uuid, status text);
             CREATE TEMP TABLE journal_entries (id uuid);
             CREATE TEMP TABLE deleted_usernames AS SELECT username FROM public.users;
             ${sql}`,
          ),
          sql,
        ).toMatch(refusal);
      }
    });
  });

  it("runs nothing of the runtime role as owner, even when a temporary view stands in for journal_entries in the cascade", async () => {
    const db = await freshDb();
    await frameOperationWithEntry(db);
    await withRoles(db, async ({ runtime }) => {
      // Die Kaskade von journal_entries auf journal_entry_revisions läuft als
      // Eigentümer der Tabelle, ihr Trigger damit auch. Fände er die Sicht in
      // pg_temp, liefe deren Funktion als Eigentümer.
      expect(
        await asRole(
          db,
          runtime,
          `CREATE FUNCTION pg_temp.wer() RETURNS uuid AS $$
           BEGIN RAISE EXCEPTION 'läuft als %', current_user; END;
           $$ LANGUAGE plpgsql;
           CREATE TEMP TABLE frame_operations (id uuid);
           CREATE TEMP VIEW journal_entries AS SELECT pg_temp.wer() AS id;
           GRANT SELECT ON pg_temp.journal_entries TO PUBLIC;
           DELETE FROM public.journal_entries;`,
        ),
      ).toMatch(/ETB lässt sich nicht löschen/);
    });
  });

  it("gives every function and procedure a fixed search path with pg_temp last", async () => {
    const db = await freshDb();
    const { rows } = await db.query<{
      signature: string;
      config: string[] | null;
    }>(
      `SELECT p.oid::regprocedure::text AS signature, p.proconfig AS config
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'patient') AND p.prokind IN ('f', 'p')
        ORDER BY 1`,
    );
    expect(rows.length).toBeGreaterThan(30);
    expect(
      rows
        .filter(
          ({ config }) =>
            !config?.includes("search_path=pg_catalog, public, pg_temp"),
        )
        .map(({ signature }) => signature),
      "Diese Funktionen suchen Tabellen und Typen über den Suchpfad der Sitzung. Abhilfe: in ihrer Migration `SET search_path = pg_catalog, public, pg_temp` an CREATE FUNCTION anhängen (auch bei CREATE OR REPLACE, das den Suchpfad sonst wieder löscht).",
    ).toEqual([]);
  });
});

describe("exercises (Migration 076)", () => {
  /** Ein Patientenprotokoll im Rahmeneinsatz, direkt in der Tabelle. */
  /** Ein Rahmeneinsatz von vor Migration 076. */
  async function insertOldFrameOperation(db: Db, name: string) {
    const id = randomUUID();
    await db.query("INSERT INTO frame_operations (id, name) VALUES ($1, $2)", [
      id,
      name,
    ]);
    return { id };
  }

  async function insertRecord(db: Db, frameOperationId: string) {
    await db.query(
      `INSERT INTO patient.records
         (id, frame_operation_id, number, created_by, kind, template_version_id)
       VALUES (gen_random_uuid(), $1, 1, 'anna', 'patientenprotokoll', $2)`,
      [
        frameOperationId,
        (await readCurrentTemplateVersion(db, "patientenprotokoll")).id,
      ],
    );
  }

  it("lets only Rahmeneinsätze from before, without Patientenprotokolle, become an exercise", async () => {
    const db = await emptyDb();
    await migrate(
      db,
      loadMigrations().filter((m) => m.name < "076_exercises.sql"),
    );
    const test = await insertOldFrameOperation(db, "Test");
    const withPatients = await insertOldFrameOperation(db, "Sanitätsdienst");
    await insertRecord(db, withPatients.id);

    await migrate(db);

    const later = await insertFrameOperation(db, {
      name: "Später",
      description: null,
    });
    const year = new Date().getFullYear();
    expect(
      (
        await db.query<{ id: string }>(
          "SELECT frame_operation_id AS id FROM exercise_candidates",
        )
      ).rows,
    ).toEqual([{ id: test.id }]);
    for (const id of [withPatients.id, later.id]) {
      await expect(
        db.query("UPDATE frame_operations SET exercise = true WHERE id = $1", [
          id,
        ]),
      ).rejects.toThrow(/lässt sich nicht ändern/);
    }
    const { rows } = await db.query<{ year: number; number: number }>(
      "UPDATE frame_operations SET exercise = true WHERE id = $1 RETURNING year, number",
      [test.id],
    );
    expect(rows).toEqual([{ year, number: 1 }]);
    // Zurück geht es nicht.
    await expect(
      db.query("UPDATE frame_operations SET exercise = false WHERE id = $1", [
        test.id,
      ]),
    ).rejects.toThrow(/lässt sich nicht ändern/);
    // Die Liste steht fest.
    await expect(
      db.query("INSERT INTO exercise_candidates VALUES ($1)", [later.id]),
    ).rejects.toThrow(/steht fest/);
  });

  it("refuses a candidate once it has Patientenprotokolle", async () => {
    const db = await emptyDb();
    await migrate(
      db,
      loadMigrations().filter((m) => m.name < "076_exercises.sql"),
    );
    const op = await insertOldFrameOperation(db, "Test");
    await migrate(db);
    await insertRecord(db, op.id);
    await expect(
      db.query("UPDATE frame_operations SET exercise = true WHERE id = $1", [
        op.id,
      ]),
    ).rejects.toThrow(/mit Patientenprotokollen/);
  });

  it("lets the runtime role delete an exercise only through delete_exercise, and never a real Rahmeneinsatz", async () => {
    const db = await freshDb();
    const exercise = await insertFrameOperation(db, {
      name: "Übung",
      description: null,
      exercise: true,
    });
    const real = await insertFrameOperation(db, {
      name: "Echt",
      description: null,
    });
    await withRoles(db, async ({ runtime, patient }) => {
      for (const op of [exercise.id, real.id]) {
        expect(
          await asRole(
            db,
            runtime,
            `SELECT set_config('einsatz.exercise_deletion', '${op}', true);
             DELETE FROM frame_operations WHERE id = '${op}'`,
          ),
        ).toMatch(/lassen sich nicht löschen/);
      }
      expect(
        await asRole(db, runtime, `SELECT delete_exercise('${real.id}')`),
      ).toMatch(/Nur Übungen lassen sich löschen/);
      expect(
        await asRole(
          db,
          runtime,
          `UPDATE frame_operations SET exercise = true WHERE id = '${real.id}'`,
        ),
      ).toMatch(/lässt sich nicht ändern/);
      expect(
        await asRole(
          db,
          runtime,
          `INSERT INTO exercise_candidates VALUES ('${real.id}')`,
        ),
      ).toMatch(/steht fest/);
      expect(
        await asRole(db, patient, `SELECT delete_exercise('${exercise.id}')`),
      ).toMatch(/permission denied/);
      expect(
        await asRole(db, runtime, `SELECT delete_exercise('${exercise.id}')`),
      ).toBeNull();
    });
  });

  it("lets the patient role delete the Patientenprotokolle of an exercise only through patient.purge_exercise", async () => {
    const db = await freshDb();
    const exercise = await insertFrameOperation(db, {
      name: "Übung",
      description: null,
      exercise: true,
    });
    const real = await insertFrameOperation(db, {
      name: "Echt",
      description: null,
    });
    await insertRecord(db, exercise.id);
    await insertRecord(db, real.id);
    await withRoles(db, async ({ runtime, patient }) => {
      expect(
        await asRole(
          db,
          patient,
          `SELECT set_config('einsatz.exercise_deletion', '${exercise.id}', true);
           DELETE FROM patient.records`,
        ),
      ).toMatch(/permission denied/);
      expect(
        await asRole(
          db,
          patient,
          `SELECT patient.purge_exercise('${real.id}')`,
        ),
      ).toMatch(/Nur Patientenprotokolle einer Übung/);
      expect(
        await asRole(
          db,
          runtime,
          `SELECT patient.purge_exercise('${exercise.id}')`,
        ),
      ).toMatch(/permission denied/);
      expect(
        await asRole(
          db,
          patient,
          `SELECT patient.purge_exercise('${exercise.id}')`,
        ),
      ).toBeNull();
    });
    // Auch der Eigentümer löscht ein Protokoll nicht an der Funktion vorbei.
    await expect(
      db.query("DELETE FROM patient.records WHERE frame_operation_id = $1", [
        exercise.id,
      ]),
    ).rejects.toThrow(/erst nach Ablauf der Aufbewahrung/);
    expect(
      (
        await db.query<{ n: number }>(
          "SELECT patient.purge_exercise($1) AS n",
          [exercise.id],
        )
      ).rows,
    ).toEqual([{ n: 1 }]);
  });
});

describe("legacy roles (Migration 092)", () => {
  it("deactivates the active accounts of Mitarbeit and Einsatzleiter mobil, ends their sessions and notes each in the Systemprotokoll", async () => {
    const db = await emptyDb();
    await migrate(
      db,
      loadMigrations().filter((m) => m.name < "092_legacy_roles.sql"),
    );
    for (const [id, username, role, deactivated] of [
      ["00000000-0000-0000-0000-000000000001", "anna", "admin", false],
      ["00000000-0000-0000-0000-000000000002", "mia", "mitarbeit", false],
      [
        "00000000-0000-0000-0000-000000000003",
        "elmo",
        "einsatzleiter_mobil",
        false,
      ],
      ["00000000-0000-0000-0000-000000000004", "otto", "mitarbeit", true],
    ] as const) {
      await db.query(
        `INSERT INTO users (id, username, password_hash, role, deactivated_at)
         VALUES ($1, $2, 'x', $3, $4)`,
        [id, username, role, deactivated ? new Date("2026-12-01") : null],
      );
      await db.query(
        `INSERT INTO sessions (token_hash, user_id, expires_at)
         VALUES ($1, $2, now() + interval '1 hour')`,
        [`hash-${username}`, id],
      );
    }

    await migrate(db);

    const { rows: users } = await db.query<{
      username: string;
      role: string;
      active: boolean;
    }>(
      "SELECT username, role, deactivated_at IS NULL AS active FROM users ORDER BY username",
    );
    expect(users).toEqual([
      { username: "anna", role: "admin", active: true },
      { username: "elmo", role: "einsatzleiter_mobil", active: false },
      { username: "mia", role: "mitarbeit", active: false },
      { username: "otto", role: "mitarbeit", active: false },
    ]);
    const { rows: sessions } = await db.query<{ token_hash: string }>(
      "SELECT token_hash FROM sessions ORDER BY token_hash",
    );
    expect(sessions.map((s) => s.token_hash)).toEqual(["hash-anna"]);
    const { rows: log } = await db.query<{ kind: string; text: string }>(
      "SELECT kind, text FROM system_log ORDER BY text",
    );
    expect(log).toEqual([
      {
        kind: "nutzer-deaktiviert",
        text: "Nutzer „elmo“ deaktiviert: Die Rolle Einsatzleiter mobil gibt es nicht mehr; als Helfer umwandeln",
      },
      {
        kind: "nutzer-deaktiviert",
        text: "Nutzer „mia“ deaktiviert: Die Rolle Mitarbeit gibt es nicht mehr; als Helfer umwandeln",
      },
    ]);
  });

  it("keeps the old roles only on deactivated accounts", async () => {
    const db = await freshDb();
    await expect(
      db.query(
        "INSERT INTO users (id, username, password_hash, role) VALUES ($1, 'neu', 'x', 'mitarbeit')",
        [randomUUID()],
      ),
    ).rejects.toThrow(/users_role_check/);
    const id = randomUUID();
    await db.query(
      `INSERT INTO users (id, username, password_hash, role, deactivated_at)
       VALUES ($1, 'alt', 'x', 'einsatzleiter_mobil', now())`,
      [id],
    );
    await expect(
      db.query("UPDATE users SET deactivated_at = NULL WHERE id = $1", [id]),
    ).rejects.toThrow(/users_role_check/);
  });

  it("drops the Zuweisung of Mitarbeit", async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ t: string | null }>(
      "SELECT to_regclass('frame_operation_members')::text AS t",
    );
    expect(rows).toEqual([{ t: null }]);
  });
});
