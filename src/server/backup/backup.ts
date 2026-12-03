import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Queryable } from "@/server/db/db";

/**
 * Sicherung und Wiederherstellung: Datenbank (pg_dump im Custom-Format) und
 * Uploads (tar.gz) in einem Verzeichnis `einsatz-<Zeit>` mit Prüfsummen in
 * `sicherung.json`. Erst fertig geschrieben wird es umbenannt, eine
 * abgebrochene Sicherung bleibt als `….unfertig` liegen und zählt nie.
 *
 * `AUTH_ENCRYPTION_KEY` gehört bewusst nicht hinein: Er wird getrennt
 * gesichert (README, Betrieb).
 */

/** Ein Fehler, den der Aufrufer so dem Menschen zeigt. */
export class BackupError extends Error {}

/**
 * Wie pg_dump und pg_restore aufgerufen werden: als Befehl mit Präfix, im
 * Container direkt, im Test über `docker run … postgres:18-alpine`.
 */
export interface PgTools {
  dump: string[];
  restore: string[];
}

export const LOCAL_PG_TOOLS: PgTools = {
  dump: ["pg_dump"],
  restore: ["pg_restore"],
};

const DUMP = "datenbank.dump";
const UPLOADS = "uploads.tar.gz";
const MANIFEST = "sicherung.json";
const PREFIX = "einsatz-";
const UNFINISHED = ".unfertig";

interface Manifest {
  erstellt: string;
  migration: string | null;
  dateien: Record<string, string>;
}

/**
 * Die Verbindung aus `DATABASE_URL` als `PG*`-Umgebungsvariablen für
 * pg_dump und pg_restore. Als Argument stünde das Passwort in der
 * Prozessliste, für jeden auf dem Host lesbar.
 */
export function pgConnectionEnv(databaseUrl: string): Record<string, string> {
  const url = new URL(databaseUrl);
  const env: Record<string, string> = {};
  const set = (name: string, value: string | null) => {
    if (value) env[name] = value;
  };
  set("PGHOST", url.searchParams.get("host") ?? url.hostname);
  set("PGPORT", url.port);
  set("PGUSER", decodeURIComponent(url.username));
  set("PGPASSWORD", decodeURIComponent(url.password));
  set("PGDATABASE", decodeURIComponent(url.pathname.slice(1)));
  set("PGSSLMODE", url.searchParams.get("sslmode"));
  return env;
}

/** Startet einen Befehl; stdin/stdout optional aus/in eine Datei. */
async function run(
  command: string[],
  io: {
    stdinFile?: string;
    stdoutFile?: string;
    env?: Record<string, string>;
  } = {},
): Promise<void> {
  const [bin, ...args] = command;
  const child = spawn(bin, args, {
    env: io.env ? { ...process.env, ...io.env } : process.env,
    stdio: [
      io.stdinFile ? "pipe" : "ignore",
      io.stdoutFile ? "pipe" : "ignore",
      "pipe",
    ],
  });
  const stderr: Buffer[] = [];
  child.stderr?.on("data", (chunk: Buffer) => stderr.push(chunk));
  const done = new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
  const streams: Promise<void>[] = [];
  if (io.stdinFile && child.stdin) {
    streams.push(pipeline(createReadStream(io.stdinFile), child.stdin));
  }
  if (io.stdoutFile && child.stdout) {
    streams.push(pipeline(child.stdout, createWriteStream(io.stdoutFile)));
  }
  const [code] = await Promise.all([done, ...streams]);
  if (code !== 0) {
    throw new BackupError(
      `${bin} ${args[0] ?? ""} schlug fehl (${code}): ${Buffer.concat(stderr).toString().trim()}`,
    );
  }
}

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

/** `einsatz-2026-12-03T1130Z`: sortiert sich zeitlich, ohne Doppelpunkt. */
export function backupName(now: Date): string {
  const iso = now.toISOString(); // 2026-12-03T11:30:12.345Z
  return `${PREFIX}${iso.slice(0, 10)}T${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
}

async function latestMigration(db: Queryable): Promise<string | null> {
  const { rows } = await db.query<{ name: string }>(
    "SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1",
  );
  return rows[0]?.name ?? null;
}

/**
 * Legt eine Sicherung unter `backupDir` an und behält danach nur die
 * `keep` neuesten. Liefert das Verzeichnis der neuen Sicherung.
 */
export async function createBackup(input: {
  db: Queryable;
  databaseUrl: string;
  uploadsDir: string;
  backupDir: string;
  keep: number;
  now?: Date;
  tools?: PgTools;
}): Promise<string> {
  const tools = input.tools ?? LOCAL_PG_TOOLS;
  const now = input.now ?? new Date();
  const final = join(input.backupDir, backupName(now));
  const partial = `${final}${UNFINISHED}`;
  await rm(partial, { recursive: true, force: true });
  await mkdir(partial, { recursive: true });
  await mkdir(input.uploadsDir, { recursive: true });

  const migration = await latestMigration(input.db);
  await run(
    [...tools.dump, "--format=custom", "--no-owner", "--no-privileges"],
    {
      stdoutFile: join(partial, DUMP),
      env: pgConnectionEnv(input.databaseUrl),
    },
  );
  await run([
    "tar",
    "-czf",
    join(partial, UPLOADS),
    "-C",
    input.uploadsDir,
    ".",
  ]);

  const manifest: Manifest = {
    erstellt: now.toISOString(),
    migration,
    dateien: {
      [DUMP]: await sha256(join(partial, DUMP)),
      [UPLOADS]: await sha256(join(partial, UPLOADS)),
    },
  };
  await writeFile(
    join(partial, MANIFEST),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  await rename(partial, final);
  await prune(input.backupDir, input.keep);
  return final;
}

/** Löscht alle fertigen Sicherungen bis auf die `keep` neuesten. */
async function prune(backupDir: string, keep: number): Promise<void> {
  const finished = (await readdir(backupDir))
    .filter((n) => n.startsWith(PREFIX) && !n.endsWith(UNFINISHED))
    .sort();
  for (const old of finished.slice(0, Math.max(0, finished.length - keep))) {
    await rm(join(backupDir, old), { recursive: true, force: true });
  }
}

/** Die fertigen Sicherungen, die neueste zuletzt. */
export async function listBackups(backupDir: string): Promise<string[]> {
  try {
    return (await readdir(backupDir))
      .filter((n) => n.startsWith(PREFIX) && !n.endsWith(UNFINISHED))
      .sort();
  } catch {
    return [];
  }
}

/**
 * Prüft eine Sicherung: Prüfsummen, Lesbarkeit des Dumps und des Archivs.
 * Liefert das Manifest; wirft `BackupError` mit dem Grund.
 */
export async function verifyBackup(
  dir: string,
  tools: PgTools = LOCAL_PG_TOOLS,
): Promise<Manifest> {
  let manifest: Manifest;
  try {
    manifest = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"));
  } catch {
    throw new BackupError(`${dir}: keine Sicherung (${MANIFEST} fehlt).`);
  }
  for (const file of [DUMP, UPLOADS]) {
    const expected = manifest.dateien?.[file];
    let actual: string;
    try {
      actual = await sha256(join(dir, file));
    } catch {
      throw new BackupError(`${dir}: ${file} fehlt.`);
    }
    if (actual !== expected) {
      throw new BackupError(`${dir}: ${file} ist beschädigt (Prüfsumme).`);
    }
  }
  await run([...tools.restore, "--list"], { stdinFile: join(dir, DUMP) });
  await run(["tar", "-tzf", join(dir, UPLOADS)]);
  return manifest;
}

async function isEmptyDir(dir: string): Promise<boolean> {
  try {
    if (!(await stat(dir)).isDirectory()) return false;
    return (await readdir(dir)).length === 0;
  } catch {
    return true;
  }
}

/**
 * Spielt eine Sicherung zurück – nur in eine leere Datenbank und ein leeres
 * Upload-Verzeichnis, damit nie Daten zweier Stände gemischt werden.
 */
export async function restoreBackup(input: {
  dir: string;
  db: Queryable;
  databaseUrl: string;
  uploadsDir: string;
  tools?: PgTools;
}): Promise<Manifest> {
  const tools = input.tools ?? LOCAL_PG_TOOLS;
  const manifest = await verifyBackup(input.dir, tools);
  const { rows } = await input.db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'",
  );
  if (rows[0].n > 0) {
    throw new BackupError(
      "Die Zieldatenbank ist nicht leer. Zurückgespielt wird nur in eine neue, leere Datenbank.",
    );
  }
  if (!(await isEmptyDir(input.uploadsDir))) {
    throw new BackupError(
      `Das Upload-Verzeichnis ${input.uploadsDir} ist nicht leer.`,
    );
  }
  await run(
    [
      ...tools.restore,
      "--no-owner",
      "--no-privileges",
      "--exit-on-error",
      // Ohne --dbname schriebe pg_restore SQL nach stdout; der Name allein
      // verrät nichts, der Rest kommt aus der Umgebung.
      "--dbname",
      pgConnectionEnv(input.databaseUrl).PGDATABASE ?? "",
    ],
    {
      stdinFile: join(input.dir, DUMP),
      env: pgConnectionEnv(input.databaseUrl),
    },
  );
  await mkdir(input.uploadsDir, { recursive: true });
  await run(["tar", "-xzf", join(input.dir, UPLOADS), "-C", input.uploadsDir]);
  return manifest;
}
