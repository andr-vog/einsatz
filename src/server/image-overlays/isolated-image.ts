import { spawn } from "node:child_process";
import { join } from "node:path";
import { ValidationError } from "@/server/validation";
import type { UploadKind } from "./image-upload";

/** So lange darf das Aufbereiten einer Datei dauern. */
export const PREPARE_TIMEOUT_MS = 30_000;

/** Speicher für den JavaScript-Teil des Aufbereitens (pdf.js). */
const PREPARE_HEAP_MB = 768;

export const PREPARE_TOO_SLOW =
  "Die Datei ließ sich nicht rechtzeitig verarbeiten.";

const PREPARE_FAILED = "Das Bild konnte nicht verarbeitet werden.";

const cliPath = () =>
  join(
    process.cwd(),
    "src",
    "server",
    "image-overlays",
    "prepare-image-cli.ts",
  );

/**
 * Was der Kindprozess aus der Umgebung des Servers erbt: nur, was Node, tsx
 * und die Bildbibliotheken brauchen (die letzte Zeile für Windows).
 */
const CHILD_ENV = [
  "PATH",
  "HOME",
  "TMPDIR",
  "NODE_ENV",
  "LANG",
  "LC_ALL",
  "TZ",
  "LD_LIBRARY_PATH",
  "FONTCONFIG_PATH",
  "FONTCONFIG_FILE",
  "SystemRoot",
  "TEMP",
  "TMP",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
] as const;

/**
 * Die Umgebung für den Kindprozess. Zugangsdaten und Schlüssel des Servers
 * (Datenbank, AUTH_ENCRYPTION_KEY, MapTiler …) gehören nicht dazu: Ein
 * Prozess, der hochgeladene Dateien dekodiert, soll sie nicht mitbekommen.
 * Gegen jemanden, der im Kindprozess Code ausführt, hilft das allein nicht;
 * im selben Container bleibt die Umgebung des Servers über /proc lesbar.
 */
export function childEnv(
  env: Record<string, string | undefined>,
): Record<string, string> {
  return Object.fromEntries(
    CHILD_ENV.flatMap((name) => {
      const value = env[name];
      return value === undefined ? [] : [[name, value]];
    }),
  );
}

// Immer nur eine Datei zugleich: Mehrere große Uploads auf einmal brächten
// sonst den Server an die Speichergrenze.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Bereitet ein Bild-Overlay wie `prepareOverlayImage` auf, aber in einem
 * eigenen Prozess: PDF-Rendern und Dekodieren blockieren so nicht die
 * Lage der anderen, eine Datei, die länger als {@link PREPARE_TIMEOUT_MS}
 * braucht, wird abgebrochen, und es läuft immer nur eine zugleich.
 */
export function prepareOverlayImageIsolated(
  kind: UploadKind,
  buffer: Buffer,
  timeoutMs = PREPARE_TIMEOUT_MS,
): Promise<{ webp: Buffer; width: number; height: number }> {
  const run = queue.then(() => runChild(kind, buffer, timeoutMs));
  queue = run.catch(() => {});
  return run;
}

function runChild(
  kind: UploadKind,
  buffer: Buffer,
  timeoutMs: number,
): Promise<{ webp: Buffer; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        `--max-old-space-size=${PREPARE_HEAP_MB}`,
        "--import",
        "tsx",
        cliPath(),
        kind,
      ],
      {
        stdio: ["pipe", "pipe", "pipe"],
        env: childEnv(process.env) as NodeJS.ProcessEnv,
      },
    );
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    // Endet das Kind vor dem Lesen (Absturz, Abbruch), ist stdin schon zu.
    child.stdin.on("error", () => {});
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) return reject(new ValidationError(PREPARE_TOO_SLOW));
      const stdout = Buffer.concat(out);
      if (code === 0 && stdout.length > 8) {
        return resolve({
          width: stdout.readUInt32BE(0),
          height: stdout.readUInt32BE(4),
          webp: stdout.subarray(8),
        });
      }
      if (code === 2) {
        return reject(
          new ValidationError(Buffer.concat(err).toString() || PREPARE_FAILED),
        );
      }
      // Absturz oder Speichergrenze: für den Nutzer wie eine kaputte Datei.
      console.error(
        `Bild-Aufbereitung beendet mit Code ${code}: ${Buffer.concat(err).toString().slice(0, 2000)}`,
      );
      reject(new ValidationError(PREPARE_FAILED));
    });
    child.stdin.end(buffer);
  });
}
