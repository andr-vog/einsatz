/** FMS-Zustände eines eingesetzten Fahrzeugs; 5 und 0 sind kein Zustand. */
export const FMS_STATES = [1, 2, 3, 4, 6, 7, 8] as const;
export type FmsStatus = (typeof FMS_STATES)[number];

/** Mit diesem Zustand beginnt ein eingesetztes Fahrzeug. */
export const INITIAL_FMS_STATUS: FmsStatus = 2;

const STATUS_TEXT: Record<FmsStatus, string> = {
  1: "Einsatzbereit über Funk",
  2: "Einsatzbereit auf Wache",
  3: "Rahmeneinsatz übernommen",
  4: "Am Einsatzort",
  6: "Nicht einsatzbereit",
  7: "Patient aufgenommen",
  8: "Am Transportziel",
};

export const fmsStatusText = (status: FmsStatus): string => STATUS_TEXT[status];

/**
 * Farbe eines Zustands nach Gruppe: einsatzbereit grün, im Rahmeneinsatz orange,
 * mit Patient bzw. am Transportziel blau, nicht einsatzbereit grau.
 */
export function fmsStatusColor(status: FmsStatus): string {
  if (status === 1 || status === 2) return "green";
  if (status === 3 || status === 4) return "orange";
  if (status === 7 || status === 8) return "blue";
  return "gray";
}

export const isFmsStatus = (value: unknown): value is FmsStatus =>
  (FMS_STATES as readonly unknown[]).includes(value);

/**
 * Sprechwunsch (5) und priorisierter Sprechwunsch (0): ein Hinweis am
 * Fahrzeug, der den Zustand nicht ersetzt und quittiert wird.
 */
export const SPEECH_REQUESTS = [5, 0] as const;
export type SpeechRequest = (typeof SPEECH_REQUESTS)[number];

const SPEECH_TEXT: Record<SpeechRequest, string> = {
  5: "Sprechwunsch",
  0: "Priorisierter Sprechwunsch",
};

export const speechRequestText = (request: SpeechRequest): string =>
  SPEECH_TEXT[request];

export const isSpeechRequest = (value: unknown): value is SpeechRequest =>
  (SPEECH_REQUESTS as readonly unknown[]).includes(value);

/** Ein priorisierter Sprechwunsch fällt rot auf, ein einfacher gelb. */
export const speechRequestColor = (request: SpeechRequest): string =>
  request === 0 ? "red" : "yellow";
