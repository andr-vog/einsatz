import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ValidationError } from "@/server/validation";

/**
 * Updates aus dem Admin. Die App baut und startet sich nicht selbst neu: Sie
 * hätte dafür Zugriff auf Docker gebraucht, also praktisch root auf dem
 * Server. Stattdessen läuft auf dem Host ein kleiner Update-Dienst
 * (`deploy/aktualisieren.sh`, eingerichtet von
 * `deploy/update-dienst-einrichten.sh`). Beide teilen sich `UPDATE_DIR`:
 *
 * - `status/` schreibt nur der Dienst; die App sieht es schreibgeschützt.
 *   `stand` hält Schlüssel=Wert-Zeilen, `neu.tsv` die Commits, die auf `main`
 *   neu sind (Commit, Datum, Titel), `protokoll.log` das Protokoll des
 *   letzten Updates.
 * - `auftrag/` schreibt nur die App: eine Datei `auftrag` mit `pruefen` oder
 *   `aktualisieren <commit>`. Der Dienst prüft den Inhalt selbst und
 *   aktualisiert nur auf den neuesten Stand von `main`.
 */

/** Ein Commit, der auf `main` neu ist. */
export interface NewCommit {
  commit: string;
  date: string;
  title: string;
}

export type RunState = "laeuft" | "ok" | "fehler";

/** Das letzte Update, wie der Dienst es meldet. */
export interface UpdateRun {
  state: RunState;
  startedAt: string | null;
  endedAt: string | null;
  target: string | null;
  message: string;
}

export interface UpdateState {
  /** Ob der Update-Dienst auf diesem Server eingerichtet ist und sich gemeldet hat. */
  installed: boolean;
  /** Commit, aus dem das laufende Image gebaut ist (`EINSATZ_VERSION`). */
  running: string | null;
  /** Wann der Dienst zuletzt auf `main` nachgesehen hat. */
  checkedAt: string | null;
  /** Commit, der auf dem Server ausgecheckt ist. */
  checkedOut: string | null;
  /** Neuester Commit auf `main`. */
  latest: string | null;
  newCommits: NewCommit[];
  updateAvailable: boolean;
  run: UpdateRun | null;
  /** Ein Auftrag der App wartet darauf, dass der Dienst ihn abholt. */
  pending: boolean;
  /** Ende des Protokolls des letzten Updates. */
  log: string;
}

const COMMIT = /^[0-9a-f]{40}$/;
const RUN_STATES: readonly RunState[] = ["laeuft", "ok", "fehler"];
const LOG_TAIL_BYTES = 64 * 1024;

/** Das Verzeichnis, das App und Update-Dienst teilen, oder `null` ohne Dienst. */
export const updateDir = (): string | null => process.env.UPDATE_DIR || null;

/** Commit des laufenden Images, beim Bauen als `EINSATZ_VERSION` mitgegeben. */
export const runningVersion = (): string | null => {
  const version = process.env.EINSATZ_VERSION?.trim() ?? "";
  return COMMIT.test(version) ? version : null;
};

const NOT_INSTALLED =
  "Der Update-Dienst ist auf diesem Server nicht eingerichtet.";

async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

function parseStatus(text: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of text.split("\n")) {
    const at = line.indexOf("=");
    if (at > 0) values.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
  }
  return values;
}

const commitOrNull = (value: string | undefined): string | null =>
  value && COMMIT.test(value) ? value : null;

function parseNewCommits(text: string | null): NewCommit[] {
  if (!text) return [];
  return text
    .split("\n")
    .map((line) => line.split("\t"))
    .filter(([commit]) => COMMIT.test(commit ?? ""))
    .map(([commit, date = "", ...title]) => ({
      commit,
      date,
      title: title.join("\t"),
    }));
}

function tail(text: string | null): string {
  if (!text) return "";
  return text.length > LOG_TAIL_BYTES
    ? text.slice(text.length - LOG_TAIL_BYTES)
    : text;
}

const EMPTY: Omit<UpdateState, "running"> = {
  installed: false,
  checkedAt: null,
  checkedOut: null,
  latest: null,
  newCommits: [],
  updateAvailable: false,
  run: null,
  pending: false,
  log: "",
};

/** Was der Update-Dienst zuletzt gemeldet hat, und ob ein Auftrag wartet. */
export async function readUpdateState(
  dir: string | null = updateDir(),
  running: string | null = runningVersion(),
): Promise<UpdateState> {
  if (!dir) return { ...EMPTY, running };
  const statusText = await readText(join(dir, "status", "stand"));
  if (statusText === null) return { ...EMPTY, running };
  const status = parseStatus(statusText);
  const latest = commitOrNull(status.get("neueste"));
  const checkedOut = commitOrNull(status.get("ausgecheckt"));
  const runState = status.get("lauf") as RunState | undefined;
  return {
    installed: true,
    running,
    checkedAt: status.get("geprueft") || null,
    checkedOut,
    latest,
    newCommits: parseNewCommits(await readText(join(dir, "status", "neu.tsv"))),
    updateAvailable: latest !== null && latest !== (running ?? checkedOut),
    run:
      runState && RUN_STATES.includes(runState)
        ? {
            state: runState,
            startedAt: status.get("lauf_beginn") || null,
            endedAt: status.get("lauf_ende") || null,
            target: commitOrNull(status.get("lauf_ziel")),
            message: status.get("lauf_meldung") ?? "",
          }
        : null,
    pending: await exists(join(dir, "auftrag", "auftrag")),
    log: tail(await readText(join(dir, "status", "protokoll.log"))),
  };
}

/** Legt den Auftrag ab; `false`, wenn schon einer wartet. */
async function placeOrder(dir: string, order: string): Promise<boolean> {
  try {
    await writeFile(join(dir, "auftrag", "auftrag"), order, { flag: "wx" });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

/** Bittet den Dienst, auf `main` nach einer neuen Version zu sehen. */
export async function requestUpdateCheck(
  dir: string | null = updateDir(),
): Promise<void> {
  const state = await readUpdateState(dir);
  if (!dir || !state.installed) throw new ValidationError(NOT_INSTALLED);
  await placeOrder(dir, "pruefen\n");
}

/**
 * Beauftragt das Update auf `commit`, den neuesten Stand von `main`, den die
 * Seite angezeigt hat. Ein anderer Commit wird abgelehnt: Wer aktualisiert,
 * soll bekommen, was er gesehen hat.
 */
export async function requestUpdate(
  commit: unknown,
  dir: string | null = updateDir(),
): Promise<void> {
  if (typeof commit !== "string" || !COMMIT.test(commit)) {
    throw new ValidationError("Unbekannte Version.");
  }
  const state = await readUpdateState(dir);
  if (!dir || !state.installed) throw new ValidationError(NOT_INSTALLED);
  if (state.run?.state === "laeuft" || state.pending) {
    throw new ValidationError("Ein Update läuft bereits.");
  }
  if (commit !== state.latest) {
    throw new ValidationError(
      "Diese Version ist nicht mehr die neueste. Bitte neu prüfen.",
    );
  }
  if (!state.updateAvailable) {
    throw new ValidationError("Die App ist bereits auf dem neuesten Stand.");
  }
  if (!(await placeOrder(dir, `aktualisieren ${commit}\n`))) {
    throw new ValidationError("Ein Update läuft bereits.");
  }
}
