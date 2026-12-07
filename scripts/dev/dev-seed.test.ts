import { generateSync } from "otplib";
import { describe, expect, it } from "vitest";
import { verifyPassword } from "@/server/auth/password";
import { verifyUserTotp } from "@/server/auth/totp";
import { findUserByUsername } from "@/server/auth/users";
import { listFrameOperations } from "@/server/frame-operations/frame-operations";
import { listIncidents } from "@/server/incidents/incidents";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { listFrameOperationVehicles } from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import {
  assertDevDatabase,
  DEFAULT_DEV_PASSWORD,
  DEFAULT_DEV_TOTP_SECRET,
  devAccount,
  devSeed,
  devSeedConfig,
  devTotpCode,
  usableTotpCode,
} from "./dev-seed";

const LOCAL = "postgres://einsatz:einsatz@localhost:5436/einsatz";

describe("assertDevDatabase", () => {
  it.each([
    "postgres://einsatz:einsatz@localhost:5436/einsatz",
    "postgres://einsatz:einsatz@LOCALHOST/einsatz",
    "postgres://einsatz:einsatz@127.0.0.1:5436/einsatz",
    "postgresql://einsatz:einsatz@[::1]:5436/einsatz",
  ])("lets a local database through: %s", (url) => {
    expect(() =>
      assertDevDatabase({ NODE_ENV: "development", DATABASE_URL: url }),
    ).not.toThrow();
    expect(() => assertDevDatabase({ DATABASE_URL: url })).not.toThrow();
  });

  it("aborts under NODE_ENV=production, even with a local database", () => {
    expect(() =>
      assertDevDatabase({ NODE_ENV: "production", DATABASE_URL: LOCAL }),
    ).toThrow(
      "Abbruch: NODE_ENV=production. Testkonten und Testdaten gibt es nur in der lokalen Entwicklung.",
    );
  });

  it.each([
    {
      url: "postgres://einsatz:geheim@db.example.org:5432/einsatz",
      shown: "Host db.example.org",
    },
    { url: "postgres://u:p@10.0.0.5/einsatz", shown: "Host 10.0.0.5" },
    { url: "postgres://u:p@127.0.0.2/einsatz", shown: "Host 127.0.0.2" },
    {
      url: "postgres://u:p@localhost.example.org/x",
      shown: "Host localhost.example.org",
    },
    {
      url: "postgres://u:p@localhost/einsatz?host=db.example.org",
      shown: "Host db.example.org",
    },
    {
      url: "postgres://u:p@localhost/einsatz?hostaddr=10.0.0.5",
      shown: "Host 10.0.0.5",
    },
    { url: "postgres:///einsatz", shown: "ohne Host" },
    { url: "kein url", shown: "keine gültige URL" },
    { url: "", shown: "nicht gesetzt" },
  ])("aborts for a database that is not local: $url", ({ url, shown }) => {
    expect(() =>
      assertDevDatabase({ NODE_ENV: "development", DATABASE_URL: url }),
    ).toThrow(
      `Abbruch: DATABASE_URL zeigt nicht auf eine lokale Datenbank (${shown}). Testkonten und Testdaten werden nur auf localhost, 127.0.0.1 oder ::1 angelegt.`,
    );
  });

  it("never shows the password of the refused URL", () => {
    expect(() =>
      assertDevDatabase({
        DATABASE_URL: "postgres://einsatz:streng-geheim@db.example.org/x",
      }),
    ).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining("streng-geheim"),
      }),
    );
  });

  it("aborts without DATABASE_URL", () => {
    expect(() => assertDevDatabase({})).toThrow("(nicht gesetzt)");
  });
});

describe("devSeedConfig", () => {
  it("takes password and TOTP secret from the environment, with local defaults", () => {
    expect(devSeedConfig({})).toEqual({
      password: DEFAULT_DEV_PASSWORD,
      totpSecret: DEFAULT_DEV_TOTP_SECRET,
    });
    expect(
      devSeedConfig({
        DEV_SEED_PASSWORD: "ein-anderes-passwort",
        DEV_SEED_TOTP_SECRET: "jbswy3dpehpk3pxp",
      }),
    ).toEqual({
      password: "ein-anderes-passwort",
      totpSecret: "JBSWY3DPEHPK3PXP",
    });
  });

  it("refuses a TOTP secret that is not Base32", () => {
    expect(() => devSeedConfig({ DEV_SEED_TOTP_SECRET: "geheim!" })).toThrow(
      "DEV_SEED_TOTP_SECRET muss Base32 sein",
    );
  });
});

describe("devAccount", () => {
  it("names the accounts there are when the key is unknown", () => {
    expect(devAccount("fuehrung").username).toBe("fuehrung@dev.local");
    expect(() => devAccount("chef")).toThrow(
      "Unbekanntes Testkonto „chef“; möglich: admin, fuehrung.",
    );
  });
});

describe("usableTotpCode", () => {
  const secret = DEFAULT_DEV_TOTP_SECRET;
  const now = new Date("2026-11-29T10:00:10Z");
  const step = Math.floor(now.getTime() / 30_000);
  const codeOf = (s: number) => generateSync({ secret, epoch: s * 30 });

  it("is the code of the running step, or of the next once that is used", () => {
    expect(usableTotpCode(secret, null, now)).toEqual({
      code: codeOf(step),
      waitMs: 0,
    });
    expect(usableTotpCode(secret, step, now)).toEqual({
      code: codeOf(step + 1),
      waitMs: 0,
    });
  });

  it("says how long to wait when the next step is used as well", () => {
    expect(usableTotpCode(secret, step + 1, now)).toEqual({
      code: null,
      waitMs: 20_001,
    });
  });
});

const CONFIG = {
  password: DEFAULT_DEV_PASSWORD,
  totpSecret: DEFAULT_DEV_TOTP_SECRET,
};

describe("devSeed", () => {
  it("creates the accounts, TOTP for Admin and Führung, a Helfer and „Übung Dev“ with its vehicles and Einsätze", async () => {
    const db = await freshDb();

    await devSeed(db, CONFIG);

    for (const { username, role } of [
      { username: "admin@dev.local", role: "admin" },
      { username: "fuehrung@dev.local", role: "fuehrung" },
      { username: "DEVMiaMitarbeit", role: "helfer" },
    ]) {
      const user = await findUserByUsername(db, username);
      expect(user?.role).toBe(role);
      expect(
        await verifyPassword(DEFAULT_DEV_PASSWORD, user!.passwordHash),
      ).toBe(true);
      // Das Test-Passwort gilt als gewählt: Die Login-Seite fragt nicht nach
      // einem eigenen.
      expect(user!.passwordChangeRequired).toBe(false);
    }
    const fuehrung = await findUserByUsername(db, "fuehrung@dev.local");
    expect(
      await verifyUserTotp(
        db,
        fuehrung!.id,
        await devTotpCode(db, "fuehrung", DEFAULT_DEV_TOTP_SECRET),
      ),
    ).toBe(true);
    const { rows: totp } = await db.query<{
      username: string;
      totp_secret: string | null;
    }>("SELECT username, totp_secret FROM users ORDER BY username");
    expect(totp.map((r) => [r.username, r.totp_secret !== null])).toEqual([
      ["DEVMiaMitarbeit", false],
      ["admin@dev.local", true],
      ["fuehrung@dev.local", true],
    ]);
    expect(totp[1].totp_secret).toMatch(/^v2:/);
    expect(totp[1].totp_secret).not.toContain(DEFAULT_DEV_TOTP_SECRET);

    const [operation] = await listFrameOperations(db);
    expect(operation).toMatchObject({ name: "Übung Dev", status: "active" });
    expect(await listFrameOperationVehicles(db, operation.id)).toHaveLength(3);
    const incidents = await listIncidents(db, operation.id);
    expect(incidents.map((i) => i.status).sort()).toEqual([
      "closed",
      "open",
      "open",
    ]);
    const { rows: assigned } = await db.query<{ incident_id: string }>(
      "SELECT incident_id FROM frame_operation_vehicles WHERE incident_id IS NOT NULL",
    );
    expect(assigned).toHaveLength(1);
    expect(
      incidents.find((i) => i.id === assigned[0].incident_id)?.status,
    ).toBe("open");
    expect(incidents.every((i) => i.mapSymbolId !== null)).toBe(true);
    const { rows: einteilung } = await db.query<{
      username: string;
      function: string;
    }>(
      `SELECT u.username, a.function FROM assignments a
         JOIN users u ON u.id = a.user_id
        WHERE a.frame_operation_id = $1 AND a.ended_at IS NULL`,
      [operation.id],
    );
    expect(einteilung).toEqual([
      { username: "DEVMiaMitarbeit", function: "fuehrungsassistenz" },
    ]);
  });

  it("logs in through the normal functions, so the Systemprotokoll reads as in real use", async () => {
    const db = await freshDb();

    await devSeed(db, CONFIG);

    const texts = (await listSystemLogEntries(db)).map((e) => e.text);
    expect(texts).toEqual(
      expect.arrayContaining([
        "Nutzer „fuehrung@dev.local“ mit der Rolle Führung angelegt",
        "Zwei-Faktor-Anmeldung (TOTP) für „admin@dev.local“ eingerichtet",
        "Anmeldung von „admin@dev.local“ mit Passwort und TOTP",
        "Anmeldung von „fuehrung@dev.local“ mit Passwort und TOTP",
        "Anmeldung von „DEVMiaMitarbeit“ mit Passwort",
      ]),
    );
    const { rows } = await db.query("SELECT 1 FROM sessions");
    expect(rows).toHaveLength(0);
  });

  it("is idempotent: a second run logs in with the second factor and creates nothing twice", async () => {
    const db = await freshDb();
    await devSeed(db, CONFIG);

    const report = await devSeed(db, CONFIG);

    expect(report).toContain(
      "Rahmeneinsatz „Übung Dev“ besteht schon, bleibt unverändert.",
    );
    const { rows: users } = await db.query("SELECT 1 FROM users");
    expect(users).toHaveLength(3);
    expect(await listFrameOperations(db)).toHaveLength(1);
    const { rows: vehicles } = await db.query("SELECT 1 FROM vehicles");
    expect(vehicles).toHaveLength(3);
    const texts = (await listSystemLogEntries(db)).map((e) => e.text);
    expect(
      texts.filter(
        (t) => t === "Anmeldung von „admin@dev.local“ mit Passwort und TOTP",
      ),
    ).toHaveLength(2);
  });

  it("brings a changed account back to its role and password", async () => {
    const db = await freshDb();
    await devSeed(db, CONFIG);
    await db.query(
      "UPDATE users SET role = 'admin', password_hash = 'x' WHERE username = 'fuehrung@dev.local'",
    );

    const report = await devSeed(db, CONFIG);

    expect(report).toEqual(
      expect.arrayContaining([
        "Rolle von fuehrung@dev.local zurückgesetzt.",
        "Passwort von fuehrung@dev.local zurückgesetzt.",
      ]),
    );
    const user = await findUserByUsername(db, "fuehrung@dev.local");
    expect(user?.role).toBe("fuehrung");
    expect(await verifyPassword(DEFAULT_DEV_PASSWORD, user!.passwordHash)).toBe(
      true,
    );
    expect(user!.passwordChangeRequired).toBe(false);
  });

  it("brings the Helfer back to active and its password", async () => {
    const db = await freshDb();
    await devSeed(db, CONFIG);
    await db.query(
      "UPDATE users SET deactivated_at = now(), password_hash = 'x' WHERE username = 'DEVMiaMitarbeit'",
    );

    const report = await devSeed(db, CONFIG);

    expect(report).toEqual(
      expect.arrayContaining([
        "Helfer DEVMiaMitarbeit reaktiviert.",
        "Passwort von DEVMiaMitarbeit zurückgesetzt.",
      ]),
    );
    const user = await findUserByUsername(db, "DEVMiaMitarbeit");
    expect(user?.active).toBe(true);
    expect(await verifyPassword(DEFAULT_DEV_PASSWORD, user!.passwordHash)).toBe(
      true,
    );
  });

  it("uses vehicles already in the Stammdaten", async () => {
    const db = await freshDb();
    await db.query(
      `INSERT INTO vehicles (id, call_sign, vehicle_type, default_leaders, default_sub_leaders, default_crew)
       VALUES (gen_random_uuid(), 'Rotkreuz Steinheim 83-1', 'RTW', 0, 1, 1)`,
    );

    await devSeed(db, CONFIG);

    const [operation] = await listFrameOperations(db);
    const callSigns = (await listFrameOperationVehicles(db, operation.id)).map(
      (v) => v.callSign,
    );
    expect(callSigns).toContain("Rotkreuz Steinheim 83-1");
    expect(callSigns).toHaveLength(3);
  });
});
