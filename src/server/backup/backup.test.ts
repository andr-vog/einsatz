import { createDecipheriv, randomBytes } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { derivedKey } from "@/server/auth/secret-box";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { listFrameOperations } from "@/server/frame-operations/frame-operations";
import { databaseUrlOf, emptyDb, freshDb } from "@/test/db";
import {
  BackupError,
  backupName,
  createBackup,
  listBackups,
  type PgTools,
  pgConnectionEnv,
  restoreBackup,
  verifyBackup,
} from "./backup";

/**
 * pg_dump/pg_restore in der Version des Servers (18), wie im App-Container;
 * hier über das Postgres-Image, das auch die Testdatenbank stellt.
 */
/** Reicht die Verbindung aus der Umgebung in den Container durch. */
const PG_ENV_FLAGS = [
  "PGHOST",
  "PGPORT",
  "PGUSER",
  "PGPASSWORD",
  "PGDATABASE",
  "PGSSLMODE",
].flatMap((name) => ["-e", name]);

const DOCKER_PG: PgTools = {
  dump: [
    "docker",
    "run",
    "--rm",
    "-i",
    "--network",
    "host",
    ...PG_ENV_FLAGS,
    "postgres:18-alpine",
    "pg_dump",
  ],
  restore: [
    "docker",
    "run",
    "--rm",
    "-i",
    "--network",
    "host",
    ...PG_ENV_FLAGS,
    "postgres:18-alpine",
    "pg_restore",
  ],
};

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "einsatz-backup-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function aBackup() {
  const db = await freshDb();
  await createFrameOperation(db, { name: "Hochwasser" });
  const uploadsDir = join(await tempDir(), "uploads");
  await mkdir(join(uploadsDir, "op1"), { recursive: true });
  await writeFile(join(uploadsDir, "op1", "plan.png"), "BILD");
  const backupDir = await tempDir();
  const dir = await createBackup({
    db,
    databaseUrl: await databaseUrlOf(db),
    uploadsDir,
    backupDir,
    keep: 3,
    now: new Date("2026-12-03T11:30:12Z"),
    tools: DOCKER_PG,
  });
  return { db, dir, backupDir };
}

describe("pgConnectionEnv", () => {
  it("splits the URL into the PG variables, decoding user and password", () => {
    expect(
      pgConnectionEnv(
        "postgres://ein%40satz:p%3Ass%20w@db.example:5433/lage?sslmode=require",
      ),
    ).toEqual({
      PGHOST: "db.example",
      PGPORT: "5433",
      PGUSER: "ein@satz",
      PGPASSWORD: "p:ss w",
      PGDATABASE: "lage",
      PGSSLMODE: "verify-full",
    });
  });

  it("checks the certificate like the app: node-postgres reads require, prefer and verify-ca as verify-full, libpq does not", () => {
    for (const mode of ["require", "prefer", "verify-ca", "verify-full"]) {
      expect(
        pgConnectionEnv(
          `postgres://einsatz:pw@db:5432/einsatz?sslmode=${mode}`,
        ),
        mode,
      ).toMatchObject({ PGSSLMODE: "verify-full" });
    }
    expect(
      pgConnectionEnv(
        "postgres://einsatz:pw@db:5432/einsatz?sslmode=require&uselibpqcompat=true",
      ),
    ).toMatchObject({ PGSSLMODE: "require" });
  });

  it("hands the CA certificate of the URL to pg_dump and pg_restore", () => {
    expect(
      pgConnectionEnv(
        "postgres://einsatz:pw@db:5432/einsatz?sslmode=verify-full&sslrootcert=/etc/einsatz/db-ca/ca.crt",
      ),
    ).toMatchObject({
      PGSSLMODE: "verify-full",
      PGSSLROOTCERT: "/etc/einsatz/db-ca/ca.crt",
    });
  });

  it("turns the node-only sslmode no-verify into libpq's require, which encrypts without checking", () => {
    expect(
      pgConnectionEnv(
        "postgres://einsatz:pw@db:5432/einsatz?sslmode=no-verify",
      ),
    ).toMatchObject({ PGSSLMODE: "require" });
  });

  it("leaves out what the URL does not name", () => {
    expect(pgConnectionEnv("postgresql://einsatz@localhost/einsatz")).toEqual({
      PGHOST: "localhost",
      PGUSER: "einsatz",
      PGDATABASE: "einsatz",
    });
  });
});

describe("handing pg_dump the connection", () => {
  it("passes the password only in the environment, never as an argument", {
    timeout: 60_000,
  }, async () => {
    const db = await freshDb();
    const record = join(await tempDir(), "aufruf.json");
    const fakeDump = [
      process.execPath,
      "-e",
      `require("fs").writeFileSync(${JSON.stringify(record)}, JSON.stringify({ argv: process.argv.slice(1), password: process.env.PGPASSWORD }))`,
      "--",
    ];
    await createBackup({
      db,
      databaseUrl: "postgres://einsatz:geheim-123@db.example:5432/lage",
      uploadsDir: join(await tempDir(), "uploads"),
      backupDir: await tempDir(),
      keep: 1,
      tools: { dump: fakeDump, restore: ["pg_restore"] },
    });

    const call = JSON.parse(await readFile(record, "utf8"));
    expect(call.password).toBe("geheim-123");
    expect(JSON.stringify(call.argv)).not.toContain("geheim-123");
  });
});

describe("backupName", () => {
  it("sorts by time and has no colon", () => {
    expect(backupName(new Date("2026-12-03T11:30:12.345Z"))).toBe(
      "einsatz-2026-12-03T113012Z",
    );
  });
});

describe("createBackup and restoreBackup", () => {
  it("restores the database and the uploads into an empty target", {
    timeout: 60_000,
  }, async () => {
    const { dir } = await aBackup();
    expect(dir).toMatch(/einsatz-2026-12-03T113012Z$/);
    expect((await readdir(dir)).sort()).toEqual([
      "datenbank.dump.enc",
      "sicherung.json",
      "uploads.tar.gz.enc",
    ]);

    const target = await emptyDb();
    const uploadsDir = join(await tempDir(), "uploads");
    const manifest = await restoreBackup({
      dir,
      db: target,
      databaseUrl: await databaseUrlOf(target),
      uploadsDir,
      tools: DOCKER_PG,
    });

    expect(manifest.migration).toMatch(/^\d{3}_.+\.sql$/);
    expect((await listFrameOperations(target)).map((o) => o.name)).toEqual([
      "Hochwasser",
    ]);
    expect(await readFile(join(uploadsDir, "op1", "plan.png"), "utf8")).toBe(
      "BILD",
    );
  });

  it("refuses a target database that is not empty", {
    timeout: 60_000,
  }, async () => {
    const { dir } = await aBackup();
    const target = await freshDb();

    await expect(
      restoreBackup({
        dir,
        db: target,
        databaseUrl: await databaseUrlOf(target),
        uploadsDir: join(await tempDir(), "uploads"),
        tools: DOCKER_PG,
      }),
    ).rejects.toThrow(
      new BackupError(
        "Die Zieldatenbank ist nicht leer. Zurückgespielt wird nur in eine neue, leere Datenbank.",
      ),
    );
  });

  it("refuses an upload directory that is not empty", {
    timeout: 60_000,
  }, async () => {
    const { dir } = await aBackup();
    const target = await emptyDb();
    const uploadsDir = await tempDir();
    await writeFile(join(uploadsDir, "alt.png"), "x");

    await expect(
      restoreBackup({
        dir,
        db: target,
        databaseUrl: await databaseUrlOf(target),
        uploadsDir,
        tools: DOCKER_PG,
      }),
    ).rejects.toThrow(BackupError);
  });

  it("keeps only the newest backups", { timeout: 120_000 }, async () => {
    const db = await freshDb();
    const backupDir = await tempDir();
    const uploadsDir = await tempDir();
    for (const hour of ["08", "09", "10"]) {
      await createBackup({
        db,
        databaseUrl: await databaseUrlOf(db),
        uploadsDir,
        backupDir,
        keep: 2,
        now: new Date(`2026-12-03T${hour}:00:00Z`),
        tools: DOCKER_PG,
      });
    }
    await mkdir(join(backupDir, "einsatz-2026-12-03T110000Z.unfertig"));

    expect(await listBackups(backupDir)).toEqual([
      "einsatz-2026-12-03T090000Z",
      "einsatz-2026-12-03T100000Z",
    ]);
  });
});

describe("verifyBackup", () => {
  it("finds a damaged file", { timeout: 60_000 }, async () => {
    const { dir } = await aBackup();
    expect(await verifyBackup(dir, DOCKER_PG)).toMatchObject({
      erstellt: "2026-12-03T11:30:12.000Z",
    });

    await writeFile(join(dir, "uploads.tar.gz.enc"), "kaputt");

    await expect(verifyBackup(dir, DOCKER_PG)).rejects.toThrow(
      new BackupError(`${dir}: uploads.tar.gz.enc ist beschädigt (Prüfsumme).`),
    );
  });

  it("refuses a directory that is no backup", async () => {
    const dir = await tempDir();
    await expect(verifyBackup(dir, DOCKER_PG)).rejects.toThrow(
      new BackupError(`${dir}: keine Sicherung (sicherung.json fehlt).`),
    );
  });
});

/** Öffnet eine verschlüsselte Datei der Sicherung so, wie es nur mit dem Schlüssel geht. */
async function decrypted(dir: string, name: string): Promise<Buffer> {
  const manifest = JSON.parse(
    await readFile(join(dir, "sicherung.json"), "utf8"),
  );
  const { iv, tag } = manifest.verschlüsselung.dateien[name];
  const decipher = createDecipheriv(
    "aes-256-gcm",
    derivedKey("einsatz-sicherung"),
    Buffer.from(iv, "base64"),
    { authTagLength: 16 },
  );
  decipher.setAAD(Buffer.from(name, "utf8"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(await readFile(join(dir, name))),
    decipher.final(),
  ]);
}

describe("encrypted backups (Spezifikation 20, Voraussetzung 2)", () => {
  it("writes database and uploads only encrypted, and says so in the manifest", {
    timeout: 60_000,
  }, async () => {
    const { dir } = await aBackup();
    const dump = await readFile(join(dir, "datenbank.dump.enc"));
    // Ein Dump im Custom-Format beginnt mit „PGDMP“, ein gzip mit 1f 8b.
    expect(dump.subarray(0, 5).toString()).not.toBe("PGDMP");
    expect(
      (await decrypted(dir, "datenbank.dump.enc")).subarray(0, 5).toString(),
    ).toBe("PGDMP");
    const uploads = await readFile(join(dir, "uploads.tar.gz.enc"));
    expect([...uploads.subarray(0, 2)]).not.toEqual([0x1f, 0x8b]);
    expect([
      ...(await decrypted(dir, "uploads.tar.gz.enc")).subarray(0, 2),
    ]).toEqual([0x1f, 0x8b]);
    const manifest = JSON.parse(
      await readFile(join(dir, "sicherung.json"), "utf8"),
    );
    expect(manifest.verschlüsselung).toMatchObject({
      verfahren: "aes-256-gcm",
      schlüssel: "AUTH_ENCRYPTION_KEY",
    });
  });

  it("refuses a backup made with another AUTH_ENCRYPTION_KEY", {
    timeout: 60_000,
  }, async () => {
    const { dir } = await aBackup();
    vi.stubEnv("AUTH_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    await expect(verifyBackup(dir, DOCKER_PG)).rejects.toThrow(
      /datenbank\.dump\.enc lässt sich nicht entschlüsseln.*AUTH_ENCRYPTION_KEY/,
    );
  });

  it("refuses a file swapped for the other one of the same backup", {
    timeout: 60_000,
  }, async () => {
    const { dir } = await aBackup();
    const manifest = JSON.parse(
      await readFile(join(dir, "sicherung.json"), "utf8"),
    );
    const files = manifest.verschlüsselung.dateien;
    [files["datenbank.dump.enc"], files["uploads.tar.gz.enc"]] = [
      files["uploads.tar.gz.enc"],
      files["datenbank.dump.enc"],
    ];
    const dump = await readFile(join(dir, "datenbank.dump.enc"));
    const uploads = await readFile(join(dir, "uploads.tar.gz.enc"));
    await writeFile(join(dir, "datenbank.dump.enc"), uploads);
    await writeFile(join(dir, "uploads.tar.gz.enc"), dump);
    [
      manifest.dateien["datenbank.dump.enc"],
      manifest.dateien["uploads.tar.gz.enc"],
    ] = [
      manifest.dateien["uploads.tar.gz.enc"],
      manifest.dateien["datenbank.dump.enc"],
    ];
    await writeFile(join(dir, "sicherung.json"), JSON.stringify(manifest));

    await expect(verifyBackup(dir, DOCKER_PG)).rejects.toThrow(
      /lässt sich nicht entschlüsseln/,
    );
  });

  it("still restores an older backup without encryption", {
    timeout: 60_000,
  }, async () => {
    const { dir } = await aBackup();
    const manifest = JSON.parse(
      await readFile(join(dir, "sicherung.json"), "utf8"),
    );
    await writeFile(
      join(dir, "datenbank.dump"),
      await decrypted(dir, "datenbank.dump.enc"),
    );
    await writeFile(
      join(dir, "uploads.tar.gz"),
      await decrypted(dir, "uploads.tar.gz.enc"),
    );
    await rm(join(dir, "datenbank.dump.enc"));
    await rm(join(dir, "uploads.tar.gz.enc"));
    const { createHash } = await import("node:crypto");
    const sha = async (name: string) =>
      createHash("sha256")
        .update(await readFile(join(dir, name)))
        .digest("hex");
    await writeFile(
      join(dir, "sicherung.json"),
      JSON.stringify({
        erstellt: manifest.erstellt,
        migration: manifest.migration,
        dateien: {
          "datenbank.dump": await sha("datenbank.dump"),
          "uploads.tar.gz": await sha("uploads.tar.gz"),
        },
      }),
    );

    const target = await emptyDb();
    const uploadsDir = join(await tempDir(), "uploads");
    await restoreBackup({
      dir,
      db: target,
      databaseUrl: await databaseUrlOf(target),
      uploadsDir,
      tools: DOCKER_PG,
    });
    expect((await listFrameOperations(target)).map((o) => o.name)).toEqual([
      "Hochwasser",
    ]);
    expect(await readFile(join(uploadsDir, "op1", "plan.png"), "utf8")).toBe(
      "BILD",
    );
  });
});
