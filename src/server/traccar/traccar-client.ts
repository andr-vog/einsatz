import type { TraccarPosition } from "./traccar-assignments";
import type { TraccarConfig } from "./traccar-config";

export interface TraccarDevice {
  id: number;
  name: string;
  status: string;
  /** Letzter Kontakt des Geräts mit Traccar. */
  lastUpdate: Date | null;
}

export interface TraccarClient {
  devices(): Promise<TraccarDevice[]>;
  /** Die jeweils letzte Position aller Geräte, die der Zugang sieht. */
  positions(): Promise<TraccarPosition[]>;
  /** Das Sitzungs-Cookie, angemeldet bei Bedarf; für die WebSocket-Schnittstelle. */
  sessionCookie(): Promise<string>;
  /** Verwirft die Sitzung; die nächste Anfrage meldet sich neu an. */
  forgetSession(): void;
}

const REQUEST_TIMEOUT_MS = 10_000;

/** Spricht die REST-Schnittstelle von Traccar; nur serverseitig. */
export function createTraccarClient(
  config: TraccarConfig,
  fetchImpl: typeof fetch = fetch,
): TraccarClient {
  let session: Promise<string> | null = null;

  async function login(): Promise<string> {
    const { credentials } = config;
    const response =
      "token" in credentials
        ? await fetchImpl(
            `${config.url}/api/session?token=${encodeURIComponent(credentials.token)}`,
            { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
          )
        : await fetchImpl(`${config.url}/api/session`, {
            method: "POST",
            body: new URLSearchParams({
              email: credentials.user,
              password: credentials.password,
            }),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          });
    await response.body?.cancel();
    if (!response.ok) {
      throw new Error(`Traccar-Anmeldung abgelehnt (${response.status}).`);
    }
    const cookie = response.headers
      .getSetCookie()
      .map((header) => header.split(";")[0])
      .find((pair) => pair.startsWith("JSESSIONID="));
    if (!cookie) throw new Error("Traccar hat kein Sitzungs-Cookie gesetzt.");
    return cookie;
  }

  function sessionCookie(): Promise<string> {
    session ??= login().catch((error) => {
      session = null;
      throw error;
    });
    return session;
  }

  async function get(path: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      const response = await fetchImpl(`${config.url}${path}`, {
        headers: { cookie: await sessionCookie(), accept: "application/json" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.status === 401 && attempt === 0) {
        await response.body?.cancel();
        session = null;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`Traccar antwortet ${response.status} auf ${path}.`);
      }
      return response.json();
    }
  }

  return {
    devices: async () => parseDevices(await get("/api/devices")),
    positions: async () => parsePositions(await get("/api/positions")),
    sessionCookie,
    forgetSession: () => {
      session = null;
    },
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const asDate = (value: unknown): Date | null => {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

function parseDevices(body: unknown): TraccarDevice[] {
  if (!Array.isArray(body)) return [];
  return body.flatMap((d) =>
    isRecord(d) && typeof d.id === "number" && typeof d.name === "string"
      ? [
          {
            id: d.id,
            name: d.name,
            status: typeof d.status === "string" ? d.status : "unknown",
            lastUpdate: asDate(d.lastUpdate),
          },
        ]
      : [],
  );
}

/** Liest Positionen, wie REST und WebSocket von Traccar sie liefern. */
export function parsePositions(body: unknown): TraccarPosition[] {
  if (!Array.isArray(body)) return [];
  return body.flatMap((p) => {
    if (!isRecord(p)) return [];
    const fixTime = asDate(p.fixTime);
    if (
      typeof p.deviceId !== "number" ||
      typeof p.latitude !== "number" ||
      typeof p.longitude !== "number" ||
      !fixTime
    ) {
      return [];
    }
    return [
      { deviceId: p.deviceId, lat: p.latitude, lng: p.longitude, fixTime },
    ];
  });
}
