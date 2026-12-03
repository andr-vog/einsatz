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
import { describe, expect, it, onTestFinished } from "vitest";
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
      PGSSLMODE: "require",
    });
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
      "datenbank.dump",
      "sicherung.json",
      "uploads.tar.gz",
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

    await writeFile(join(dir, "uploads.tar.gz"), "kaputt");

    await expect(verifyBackup(dir, DOCKER_PG)).rejects.toThrow(
      new BackupError(`${dir}: uploads.tar.gz ist beschädigt (Prüfsumme).`),
    );
  });

  it("refuses a directory that is no backup", async () => {
    const dir = await tempDir();
    await expect(verifyBackup(dir, DOCKER_PG)).rejects.toThrow(
      new BackupError(`${dir}: keine Sicherung (sicherung.json fehlt).`),
    );
  });
});
