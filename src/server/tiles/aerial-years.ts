/**
 * Die Befliegungsjahre des Luftbilds. Der Dienst WMS_LGL-BW_HIST_DOP_2020-2029
 * des LGL hat je Befliegungsjahr einen Layer; ein neuer Jahrgang kommt dazu,
 * sobald das LGL ihn freigibt. Die App liest die Jahre deshalb aus den
 * Capabilities des Dienstes, einmal am Tag, statt aus einer festen Liste. Ein
 * Jahr, das der Dienst nicht kennt, ließe jede Kachel scheitern; die
 * Capabilities nennen nur, was er kennt.
 */

export const AERIAL_SERVICE =
  "https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_HIST_DOP_2020-2029";

export const AERIAL_CAPABILITIES_URL = `${AERIAL_SERVICE}?SERVICE=WMS&REQUEST=GetCapabilities&VERSION=1.3.0`;

/**
 * So viele Jahrgänge liegen übereinander, der neueste oben. Das Land wird im
 * Wechsel je zur Hälfte beflogen; vier Jahre decken es auch dann ab, wenn ein
 * Jahrgang Lücken hat.
 */
export const AERIAL_LAYER_COUNT = 4;

/**
 * Die Jahre, wenn der Dienst nicht sagt, welche er hat (beim ersten Start
 * ohne Netz zum LGL); ältestes zuerst.
 */
export const FALLBACK_AERIAL_YEARS: readonly string[] = [
  "2022",
  "2023",
  "2024",
  "2025",
];

const DAY_MS = 24 * 60 * 60 * 1000;
/** Nach einem Fehler wird frühestens nach dieser Zeit wieder gefragt. */
const RETRY_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;
const MAX_CAPABILITIES_BYTES = 1024 * 1024;

/**
 * Die neuesten {@link AERIAL_LAYER_COUNT} Befliegungsjahre aus den
 * Capabilities, ältestes zuerst; null, wenn sie keins nennen.
 */
export function parseAerialYears(xml: string): string[] | null {
  const years = new Set<string>();
  for (const [, name] of xml.matchAll(
    /<Layer\b[^>]*>\s*<Name>([^<]*)<\/Name>/g,
  )) {
    if (/^20\d\d$/.test(name.trim())) years.add(name.trim());
  }
  if (years.size === 0) return null;
  return [...years].sort().slice(-AERIAL_LAYER_COUNT);
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Hält die Befliegungsjahre im Speicher und fragt den Dienst einmal am Tag. */
export class AerialYears {
  private years: readonly string[] = FALLBACK_AERIAL_YEARS;
  private validUntil = Number.NEGATIVE_INFINITY;
  private loading: Promise<readonly string[]> | null = null;

  constructor(private readonly fetchCapabilities: Fetch) {}

  /** Die Jahre, ältestes zuerst; fragt den Dienst, wenn sie abgelaufen sind. */
  current(now = Date.now()): Promise<readonly string[]> {
    if (now < this.validUntil) return Promise.resolve(this.years);
    this.loading ??= this.load(now).finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async load(now: number): Promise<readonly string[]> {
    try {
      const years = parseAerialYears(await this.fetchText());
      if (!years) throw new Error("keine Befliegungsjahre in den Capabilities");
      this.years = years;
      this.validUntil = now + DAY_MS;
    } catch (err) {
      console.warn(
        `Befliegungsjahre des Luftbilds nicht lesbar (${(err as Error).message}); bleibe bei ${this.years.join(", ")}.`,
      );
      this.validUntil = now + RETRY_MS;
    }
    return this.years;
  }

  private async fetchText(): Promise<string> {
    const response = await this.fetchCapabilities(AERIAL_CAPABILITIES_URL, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "error",
      headers: { "User-Agent": "Lagefuehrung-Kachelproxy" },
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`HTTP ${response.status}`);
    }
    const text = await response.text();
    if (text.length > MAX_CAPABILITIES_BYTES) throw new Error("zu groß");
    return text;
  }
}
