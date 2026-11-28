import { describe, expect, it } from "vitest";
import { emptyDb } from "@/test/db";
import type { Db } from "./db";
import { loadMigrations, migrate } from "./migrations";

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
        "operations",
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

  it("refuses to delete or truncate a Nutzer, even beside the application", async () => {
    const db = await emptyDb();
    await migrate(db);
    await db.query(
      `INSERT INTO users (id, username, password_hash, role)
       VALUES ('00000000-0000-0000-0000-000000000001', 'anna', 'x', 'admin')`,
    );

    await expect(db.query("DELETE FROM users")).rejects.toThrow(
      /nicht löschen, nur deaktivieren/,
    );
    await expect(db.query("TRUNCATE users CASCADE")).rejects.toThrow(
      /nicht löschen, nur deaktivieren/,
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

    await migrate(db);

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
});
