/**
 * Auswertung des Lasttests (Spezifikation 27, PR 7): Kennzahlen je Messreihe
 * und der Bericht, wie ihn `npm run lasttest` am Ende ausgibt.
 */

/** Kennzahlen einer Messreihe in Millisekunden. */
export interface Summary {
  count: number;
  p50: number | null;
  p95: number | null;
  max: number | null;
}

/** Das p-Quantil (0–100) nach der Nearest-Rank-Methode; leer `null`. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

export function summarize(values: number[]): Summary {
  return {
    count: values.length,
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    max: values.length ? Math.max(...values) : null,
  };
}

/** Was der Lasttest misst; je Reihe die Einzelwerte in Millisekunden. */
export interface Measurements {
  /** „Einsatz eröffnen“: Klick bis zurück in der Liste. */
  incidentActions: number[];
  /** ETB-Eintrag: Absenden bis das Eingabefeld leer ist (Server-Action). */
  entryActions: number[];
  /** ETB-Eintrag: Absenden bis er in einer Lageansicht steht, je Ansicht. */
  liveLatencies: number[];
  /** Neuladen der Lageansicht (`router.refresh`, RSC-Anfrage), je Ansicht. */
  refreshes: number[];
  /** Einträge, die am Ende in einer Lageansicht fehlten (Summe über alle). */
  missing: number;
  /** Einträge, die am Ende in der ersten Lageansicht mehrfach standen. */
  duplicates: number;
  /** Gesendete Ortungen und davon gescheiterte. */
  positionsSent: number;
  positionsFailed: number;
  /** Dauer des ganzen Laufs. */
  durationMs: number;
  viewers: number;
  /** Wie viele Arbeitsplätze gleichzeitig schrieben. */
  writers: number;
}

const ms = (value: number | null) =>
  value === null ? "–" : `${Math.round(value)} ms`;

function row(label: string, values: number[]): string {
  const { count, p50, p95, max } = summarize(values);
  return `${label.padEnd(34)} ${String(count).padStart(6)}  p50 ${ms(p50).padStart(8)}  p95 ${ms(p95).padStart(8)}  max ${ms(max).padStart(8)}`;
}

/** Der Bericht als Text, eine Zeile je Messreihe. */
export function report(m: Measurements): string {
  const minutes = m.durationMs / 60_000;
  return [
    `Lasttest: ${m.viewers} Lageansichten, ${m.writers} ${
      m.writers === 1
        ? "schreibender Arbeitsplatz"
        : "schreibende Arbeitsplätze"
    }, Dauer ${minutes.toFixed(1)} min`,
    row("Einsatz eröffnen (Action)", m.incidentActions),
    row("ETB-Eintrag (Action)", m.entryActions),
    row("ETB-Eintrag live sichtbar", m.liveLatencies),
    row("Neuladen der Lageansicht (RSC)", m.refreshes),
    `Neuladen je Lageansicht und Minute: ${
      m.viewers && minutes > 0
        ? (m.refreshes.length / m.viewers / minutes).toFixed(1)
        : "–"
    }`,
    `Fehlende Einträge am Ende: ${m.missing}`,
    `Doppelte Einträge am Ende: ${m.duplicates}`,
    `Ortungen gesendet: ${m.positionsSent}, gescheitert: ${m.positionsFailed}`,
  ].join("\n");
}

/** Die Einstellungen des Laufs, aus Umgebungsvariablen. */
export interface Options {
  baseUrl: string;
  users: string[];
  viewers: number;
  /** Schreibende Arbeitsplätze, je eines der ersten Konten; schreiben gleichzeitig. */
  writers: number;
  incidents: number;
  /** ETB-Einträge je schreibendem Arbeitsplatz. */
  entries: number;
  entryIntervalMs: number;
  frameOperationId: string | null;
  osmandUrl: string | null;
  deviceIds: string[];
  positionIntervalMs: number;
}

const LIVE_CONNECTIONS_PER_USER = 10;

function count(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error(`${name} muss eine ganze Zahl ab 0 sein.`);
  return value;
}

const list = (raw: string | undefined) =>
  (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * Liest die Einstellungen. Jede Lageansicht hält eine Live-Verbindung, und
 * der Server erlaubt je Konto zehn; die schreibenden Ansichten zählen mit.
 * Jeder schreibende Arbeitsplatz braucht ein eigenes Konto (erst damit ist es
 * wie im ELW: mehrere Menschen schreiben gleichzeitig ins selbe ETB).
 */
export function readOptions(env: Record<string, string | undefined>): Options {
  const baseUrl = (env.LT_BASE_URL ?? "").replace(/\/+$/, "");
  if (!/^https?:\/\//.test(baseUrl))
    throw new Error("LT_BASE_URL fehlt (z. B. https://kopie.example.org).");
  const users = list(env.LT_USERS);
  if (users.length === 0)
    throw new Error(
      "LT_USERS fehlt: Konten mit Komma getrennt, das erste legt an.",
    );
  const viewers = count(env, "LT_VIEWERS", 20);
  const writers = count(env, "LT_WRITERS", 1);
  if (writers < 1 || writers > users.length)
    throw new Error(
      `LT_WRITERS muss zwischen 1 und ${users.length} liegen: je schreibendem Arbeitsplatz ein eigenes Konto aus LT_USERS.`,
    );
  const capacity = users.length * LIVE_CONNECTIONS_PER_USER - writers;
  if (viewers > capacity)
    throw new Error(
      `${viewers} Lageansichten brauchen mehr Konten: je Konto höchstens ${LIVE_CONNECTIONS_PER_USER} Live-Verbindungen, mit ${users.length} also höchstens ${capacity} Ansichten.`,
    );
  const osmandUrl = env.LT_OSMAND_URL?.trim() || null;
  const deviceIds = list(env.LT_DEVICES);
  if (osmandUrl && deviceIds.length === 0)
    throw new Error(
      "Mit LT_OSMAND_URL braucht es LT_DEVICES (Kennungen der Geräte).",
    );
  return {
    baseUrl,
    users,
    viewers,
    writers,
    incidents: count(env, "LT_INCIDENTS", 100),
    entries: count(env, "LT_ENTRIES", 1000),
    entryIntervalMs: count(env, "LT_ENTRY_INTERVAL_MS", 500),
    frameOperationId: env.LT_RAHMENEINSATZ?.trim() || null,
    osmandUrl,
    deviceIds,
    positionIntervalMs: count(env, "LT_POSITION_INTERVAL_MS", 10_000),
  };
}

/** Welches Konto die Lageansicht `index` öffnet: reihum, nach dem ersten, das anlegt. */
export function userOfViewer(index: number, users: string[]): number {
  return (index + 1) % users.length;
}

/** Eine OsmAnd-Ortung (Traccar, Port 5055) um einen Punkt herum. */
export function osmandUrl(
  base: string,
  deviceId: string,
  round: number,
  index: number,
  now: Date,
): string {
  // Kreisbahn von etwa 1 km um Ludwigsburg, je Gerät versetzt.
  const angle = (round / 12 + index / 7) * 2 * Math.PI;
  const lat = 48.8975 + 0.009 * Math.sin(angle);
  const lon = 9.1916 + 0.013 * Math.cos(angle);
  const url = new URL(base);
  url.searchParams.set("id", deviceId);
  url.searchParams.set("lat", lat.toFixed(6));
  url.searchParams.set("lon", lon.toFixed(6));
  url.searchParams.set("timestamp", String(Math.floor(now.getTime() / 1000)));
  return url.toString();
}

/**
 * Der Text des i-ten Eintrags eines Laufs; die Marke findet ihn in jeder
 * Ansicht wieder, auch wenn ein früherer Lauf denselben Rahmeneinsatz nutzte.
 */
export const entryMark = (run: string, i: number) =>
  `${run}-${String(i).padStart(6, "0")}`;
export const entryText = (run: string, i: number) =>
  `Lasttest LT-${entryMark(run, i)}`;
export const ENTRY_MARK = /LT-([a-z0-9]{4}-\d{6})/g;

/** Vier Zeichen, die einen Lauf kennzeichnen. */
export const runId = () =>
  Math.random().toString(36).slice(2, 6).padEnd(4, "0");

/** Wie viele Marken mehr als einmal im Text stehen (doppelt angelegte Einträge). */
export function countDuplicates(text: string): number {
  const seen = new Map<string, number>();
  for (const match of text.matchAll(ENTRY_MARK))
    seen.set(match[1], (seen.get(match[1]) ?? 0) + 1);
  return [...seen.values()].filter((n) => n > 1).length;
}
