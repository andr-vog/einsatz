import { randomBytes, randomUUID } from "node:crypto";
import {
  link,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { openSecret, sealSecret } from "@/server/auth/secret-box";
import { assertUuid } from "@/server/validation";

/**
 * Die Schlüssel des Patientenprotokolls (Spezifikation 20, Voraussetzung 2):
 * einer je Rahmeneinsatz, getrennt von der Datenbank, mit Kennung (Version)
 * für die Rotation. Wird er nach Ablauf der Aufbewahrung vernichtet, sind die
 * Protokolle des Rahmeneinsatzes auch in alten Datenbank-Sicherungen
 * unlesbar.
 */
export interface PatientKeyStore {
  /** Der aktuelle Schlüssel; beim ersten Aufruf je Rahmeneinsatz entsteht er. */
  current(frameOperationId: string): Promise<{ version: number; key: Buffer }>;
  /** Eine bestimmte Version, etwa für ältere Daten nach einer Rotation. */
  get(frameOperationId: string, version: number): Promise<Buffer>;
  /** Legt eine neue Version an, mit der ab jetzt verschlüsselt wird. */
  rotate(frameOperationId: string): Promise<number>;
  /** Vernichtet alle Versionen; danach ist nichts mehr zu entschlüsseln. */
  destroy(frameOperationId: string): Promise<void>;
}

const KEY_BYTES = 32;
const KEY_FILE = /^([1-9][0-9]*)\.key$/;

/** Das Verzeichnis der Schlüsseldateien: `PATIENT_KEY_DIR`, sonst `data/patient-keys`. */
export function patientKeyDir(): string {
  return (
    process.env.PATIENT_KEY_DIR ||
    // Laufzeitpfad: Turbopack soll ihn nicht verfolgen (s. image-storage.ts).
    join(/* turbopackIgnore: true */ process.cwd(), "data", "patient-keys")
  );
}

/**
 * Schlüssel als Dateien in einem eigenen Verzeichnis (eigenes Volume, nicht
 * in den Datenbank-Sicherungen): je Rahmeneinsatz ein Unterverzeichnis, je
 * Version eine Datei `<version>.key`, nur für den Eigentümer lesbar. Der
 * Inhalt ist mit `AUTH_ENCRYPTION_KEY` verschlüsselt und an Rahmeneinsatz und
 * Version gebunden: Wer nur das Volume hat, liest nichts, und eine kopierte
 * Datei öffnet keinen anderen Rahmeneinsatz.
 */
export function fileKeyStore(dir: string = patientKeyDir()): PatientKeyStore {
  const cache = new Map<string, Buffer>();
  const dirOf = (frameOperationId: string) => {
    assertUuid(frameOperationId);
    return join(dir, frameOperationId);
  };
  const context = (frameOperationId: string, version: number) =>
    `patient-key:${frameOperationId}:${version}`;

  async function versions(frameOperationId: string): Promise<number[]> {
    try {
      return (await readdir(dirOf(frameOperationId)))
        .map((name) => KEY_FILE.exec(name)?.[1])
        .filter((v): v is string => v !== undefined)
        .map(Number);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  /**
   * Legt die Version an, wenn es sie noch nicht gibt; liefert, ob sie neu
   * ist. Erst ganz geschrieben, dann per `link` unter ihrem Namen: Wer
   * gleichzeitig anlegt, verliert und liest die fertige Datei.
   */
  async function create(
    frameOperationId: string,
    version: number,
  ): Promise<boolean> {
    const target = dirOf(frameOperationId);
    await mkdir(target, { recursive: true, mode: 0o700 });
    const sealed = sealSecret(
      randomBytes(KEY_BYTES).toString("base64"),
      context(frameOperationId, version),
    );
    const temporary = join(target, `.${version}.${randomUUID()}.tmp`);
    await writeFile(temporary, sealed, { mode: 0o600, flag: "wx" });
    try {
      await link(temporary, join(target, `${version}.key`));
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw error;
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async function get(frameOperationId: string, version: number) {
    const file = join(dirOf(frameOperationId), `${version}.key`);
    const cached = cache.get(file);
    if (cached) return cached;
    let sealed: string;
    try {
      sealed = await readFile(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new Error(
          `Der Schlüssel ${version} des Rahmeneinsatzes ${frameOperationId} fehlt oder ist vernichtet.`,
        );
      }
      throw error;
    }
    const key = Buffer.from(
      openSecret(sealed, context(frameOperationId, version)),
      "base64",
    );
    if (key.length !== KEY_BYTES) {
      throw new Error(`Die Schlüsseldatei ${file} ist beschädigt.`);
    }
    cache.set(file, key);
    return key;
  }

  return {
    async current(frameOperationId) {
      let known = await versions(frameOperationId);
      if (known.length === 0) {
        await create(frameOperationId, 1);
        known = await versions(frameOperationId);
      }
      const version = Math.max(...known);
      return { version, key: await get(frameOperationId, version) };
    },
    get,
    async rotate(frameOperationId) {
      for (;;) {
        const version = Math.max(0, ...(await versions(frameOperationId))) + 1;
        if (await create(frameOperationId, version)) return version;
      }
    },
    async destroy(frameOperationId) {
      const target = dirOf(frameOperationId);
      await rm(target, { recursive: true, force: true });
      for (const file of cache.keys()) {
        if (file.startsWith(`${target}/`)) cache.delete(file);
      }
    },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ergebnis von {@link checkKeyDir}. */
export interface KeyDirCheck {
  frameOperations: number;
  /** Schlüssel, die sich mit dem aktuellen `AUTH_ENCRYPTION_KEY` öffnen ließen. */
  keys: number;
  problems: string[];
}

/**
 * Prüft ein Verzeichnis mit Schlüsseldateien, etwa eine zurückgeholte
 * Sicherung des Volumes: Lässt sich jeder Schlüssel jedes Rahmeneinsatzes mit
 * dem aktuellen `AUTH_ENCRYPTION_KEY` öffnen, und liegt dort nichts Fremdes?
 * Halbfertige Dateien (`.<version>.….tmp`) zählen nicht.
 */
export async function checkKeyDir(dir: string): Promise<KeyDirCheck> {
  const result: KeyDirCheck = { frameOperations: 0, keys: 0, problems: [] };
  let entries: string[];
  try {
    entries = (await readdir(dir)).sort();
  } catch (error) {
    result.problems.push(
      `${dir}: nicht lesbar (${(error as NodeJS.ErrnoException).code ?? error})`,
    );
    return result;
  }
  const store = fileKeyStore(dir);
  for (const entry of entries) {
    if (!UUID.test(entry)) {
      result.problems.push(`${join(dir, entry)}: gehört nicht hierher`);
      continue;
    }
    result.frameOperations += 1;
    let files: string[];
    try {
      files = (await readdir(join(dir, entry))).sort();
    } catch {
      result.problems.push(`${join(dir, entry)}: kein lesbares Verzeichnis`);
      continue;
    }
    for (const file of files) {
      if (file.startsWith(".") && file.endsWith(".tmp")) continue;
      const version = KEY_FILE.exec(file)?.[1];
      if (version === undefined) {
        result.problems.push(`${join(dir, entry, file)}: gehört nicht hierher`);
        continue;
      }
      try {
        await store.get(entry, Number(version));
        result.keys += 1;
      } catch (error) {
        result.problems.push(
          `${join(dir, entry, file)}: lässt sich nicht öffnen (${error instanceof Error ? error.message : error})`,
        );
      }
    }
  }
  return result;
}

const globalForKeys = globalThis as unknown as {
  einsatzPatientKeyStore?: PatientKeyStore;
};

/** Der Schlüsselspeicher der laufenden App (`PATIENT_KEY_DIR`), einmal je Prozess. */
export function patientKeyStore(): PatientKeyStore {
  globalForKeys.einsatzPatientKeyStore ??= fileKeyStore();
  return globalForKeys.einsatzPatientKeyStore;
}
