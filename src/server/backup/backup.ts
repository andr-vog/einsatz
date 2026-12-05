import { spawn } from "node:child_process";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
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
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { derivedKey } from "@/server/auth/secret-box";
import type { Queryable } from "@/server/db/db";

/**
 * Sicherung und Wiederherstellung: Datenbank (pg_dump im Custom-Format) und
 * Uploads (tar.gz) in einem Verzeichnis `einsatz-<Zeit>` mit Prüfsummen in
 * `sicherung.json`. Erst fertig geschrieben wird es umbenannt, eine
 * abgebrochene Sicherung bleibt als `….unfertig` liegen und zählt nie.
 *
 * Beide Dateien sind verschlüsselt (AES-256-GCM, Spezifikation 20,
 * Voraussetzung 2), mit einem aus `AUTH_ENCRYPTION_KEY` abgeleiteten
 * Schlüssel. Der Schlüssel gehört bewusst nicht hinein: Er wird getrennt
 * gesichert (README, Betrieb). Ältere Sicherungen ohne Verschlüsselung
 * lassen sich weiter prüfen und zurückspielen.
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
const ENCRYPTED = ".enc";
const CIPHER = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MANIFEST = "sicherung.json";
const PREFIX = "einsatz-";
const UNFINISHED = ".unfertig";

interface Manifest {
  erstellt: string;
  migration: string | null;
  /** Prüfsumme (SHA-256) je Datei, bei verschlüsselten über den Geheimtext. */
  dateien: Record<string, string>;
  /** Fehlt bei älteren Sicherungen ohne Verschlüsselung. */
  verschlüsselung?: {
    verfahren: typeof CIPHER;
    schlüssel: "AUTH_ENCRYPTION_KEY";
    dateien: Record<string, { iv: string; tag: string }>;
  };
}

/** Eigener Schlüssel für die Sicherungen, abgeleitet aus AUTH_ENCRYPTION_KEY. */
const backupKey = () => derivedKey("einsatz-sicherung");

/**
 * Verschlüsselt, was in `stream` geschrieben wird, nach `file`; der Name der
 * Datei geht als authentisierte Angabe ein, damit sich die beiden Dateien
 * einer Sicherung nicht vertauschen lassen. `done` liefert IV und Tag fürs
 * Manifest, sobald die Datei geschrieben ist.
 */
function encryptTo(file: string, name: string) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(CIPHER, backupKey(), iv, {
    authTagLength: TAG_BYTES,
  });
  cipher.setAAD(Buffer.from(name, "utf8"));
  const written = pipeline(cipher, createWriteStream(file, { mode: 0o600 }));
  return {
    stream: cipher,
    done: written.then(() => ({
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
    })),
  };
}

/**
 * Die Datei einer Sicherung als Kette von Streams für {@link run}: bei
 * verschlüsselten Sicherungen mit Entschlüsselung. Stimmt der Tag nicht
 * (anderer Schlüssel, Manipulation), scheitert die Kette am Ende.
 */
function readPlain(dir: string, manifest: Manifest, plainName: string) {
  const encryption = manifest.verschlüsselung;
  if (!encryption) return [createReadStream(join(dir, plainName))];
  const name = `${plainName}${ENCRYPTED}`;
  const meta = encryption.dateien?.[name];
  if (!meta) throw new BackupError(`${dir}: ${name} fehlt im Manifest.`);
  const decipher = createDecipheriv(
    CIPHER,
    backupKey(),
    Buffer.from(meta.iv, "base64"),
    { authTagLength: TAG_BYTES },
  );
  decipher.setAAD(Buffer.from(name, "utf8"));
  decipher.setAuthTag(Buffer.from(meta.tag, "base64"));
  return [createReadStream(join(dir, name)), decipher];
}

/** Die Dateien einer Sicherung, wie sie im Verzeichnis liegen. */
const filesOf = (manifest: Manifest) =>
  manifest.verschlüsselung
    ? [`${DUMP}${ENCRYPTED}`, `${UPLOADS}${ENCRYPTED}`]
    : [DUMP, UPLOADS];

/**
 * Die Verbindung aus `DATABASE_URL` als `PG*`-Umgebungsvariablen für
 * pg_dump und pg_restore, samt TLS-Modus und CA-Zertifikat. Als Argument stünde das Passwort in der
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
  set("PGSSLMODE", libpqSslMode(url.searchParams));
  set("PGSSLROOTCERT", url.searchParams.get("sslrootcert"));
  return env;
}

/**
 * Der TLS-Modus für libpq, so streng wie node-postgres ihn für die App
 * liest: Dort heißen `prefer`, `require` und `verify-ca` dasselbe wie
 * `verify-full` (Zertifikat und Name geprüft), bei libpq prüfen sie weniger
 * oder nichts. Nur mit `uselibpqcompat=true` gilt für beide libpq. `no-verify`
 * kennt nur node-postgres; libpq verschlüsselt mit `require` ebenso, ohne zu
 * prüfen.
 */
function libpqSslMode(params: URLSearchParams): string | null {
  const sslmode = params.get("sslmode");
  if (sslmode === "no-verify") return "require";
  if (params.get("uselibpqcompat") === "true") return sslmode;
  return sslmode === "prefer" ||
    sslmode === "require" ||
    sslmode === "verify-ca"
    ? "verify-full"
    : sslmode;
}

/**
 * Startet einen Befehl; stdin optional aus einer Kette von Streams (Datei,
 * ggf. Entschlüsselung), stdout optional in einen Stream.
 */
async function run(
  command: string[],
  io: {
    stdin?: NodeJS.ReadableStream[];
    stdout?: NodeJS.WritableStream;
    env?: Record<string, string>;
  } = {},
): Promise<void> {
  const [bin, ...args] = command;
  const child = spawn(bin, args, {
    env: io.env ? { ...process.env, ...io.env } : process.env,
    stdio: [
      io.stdin ? "pipe" : "ignore",
      io.stdout ? "pipe" : "ignore",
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
  if (io.stdin && child.stdin) {
    streams.push(chain([...io.stdin, child.stdin]));
  }
  if (io.stdout && child.stdout) {
    streams.push(pipeline(child.stdout, io.stdout));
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
  const dumpName = `${DUMP}${ENCRYPTED}`;
  const dump = encryptTo(join(partial, dumpName), dumpName);
  await run(
    [...tools.dump, "--format=custom", "--no-owner", "--no-privileges"],
    { stdout: dump.stream, env: pgConnectionEnv(input.databaseUrl) },
  );
  const uploadsName = `${UPLOADS}${ENCRYPTED}`;
  const uploads = encryptTo(join(partial, uploadsName), uploadsName);
  await run(["tar", "-czf", "-", "-C", input.uploadsDir, "."], {
    stdout: uploads.stream,
  });

  const manifest: Manifest = {
    erstellt: now.toISOString(),
    migration,
    dateien: {
      [dumpName]: await sha256(join(partial, dumpName)),
      [uploadsName]: await sha256(join(partial, uploadsName)),
    },
    verschlüsselung: {
      verfahren: CIPHER,
      schlüssel: "AUTH_ENCRYPTION_KEY",
      dateien: {
        [dumpName]: await dump.done,
        [uploadsName]: await uploads.done,
      },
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
  for (const file of filesOf(manifest)) {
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
  if (manifest.verschlüsselung) {
    // Erst ganz entschlüsseln: Nur so prüft der Tag die ganze Datei, bevor
    // ein Werkzeug sie liest.
    for (const plain of [DUMP, UPLOADS]) {
      try {
        await chain([...readPlain(dir, manifest, plain), discard()]);
      } catch (error) {
        if (error instanceof BackupError) throw error;
        throw new BackupError(
          `${dir}: ${plain}${ENCRYPTED} lässt sich nicht entschlüsseln; ist es dieselbe AUTH_ENCRYPTION_KEY wie beim Sichern?`,
        );
      }
    }
  }
  await run([...tools.restore, "--list"], {
    stdin: readPlain(dir, manifest, DUMP),
  });
  await run(["tar", "-tzf", "-"], { stdin: readPlain(dir, manifest, UPLOADS) });
  return manifest;
}

/** `pipeline` über eine Kette, deren Länge erst zur Laufzeit feststeht. */
const chain = (
  streams: (NodeJS.ReadableStream | NodeJS.WritableStream)[],
): Promise<void> =>
  (pipeline as (...streams: unknown[]) => Promise<void>)(...streams);

/** Ein Ziel, das alles verwirft, etwa um eine Datei nur zu prüfen. */
const discard = () =>
  new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });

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
      stdin: readPlain(input.dir, manifest, DUMP),
      env: pgConnectionEnv(input.databaseUrl),
    },
  );
  await mkdir(input.uploadsDir, { recursive: true });
  await run(["tar", "-xzf", "-", "-C", input.uploadsDir], {
    stdin: readPlain(input.dir, manifest, UPLOADS),
  });
  return manifest;
}
