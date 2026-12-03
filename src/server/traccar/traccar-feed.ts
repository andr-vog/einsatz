import type { TraccarPosition } from "./traccar-assignments";
import { parsePositions, type TraccarClient } from "./traccar-client";

export const BACKOFF_START_MS = 1_000;
export const BACKOFF_MAX_MS = 60_000;
/** Takt der REST-Abfrage, solange die WebSocket-Verbindung fehlt. */
export const POLL_INTERVAL_MS = 15_000;

/** Der Teil eines WebSockets, den der Feed braucht. */
export interface SocketLike {
  addEventListener(
    type: "open" | "message" | "close" | "error",
    listener: (event: { data?: unknown }) => void,
  ): void;
  close(): void;
}

export interface TraccarFeed {
  stop(): void;
  /** Ob die WebSocket-Verbindung gerade steht. */
  connected(): boolean;
  /** Die jüngste bekannte Position eines Geräts. */
  latest(deviceId: number): TraccarPosition | undefined;
  /** Woran es gerade scheitert, Traccar zu erreichen; sonst `null`. */
  problem(): string | null;
}

/**
 * Fehlertext samt Ursache, etwa der unbekannte Rechnername hinter „fetch
 * failed“. Ein Token, den eine URL darin trägt, wird maskiert: Der Text landet
 * im Log und im Hinweis an Admins.
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return maskTokens(String(error));
  const { cause } = error;
  return maskTokens(
    cause instanceof Error
      ? `${error.message} (${cause.message})`
      : error.message,
  );
}

const maskTokens = (text: string) =>
  text.replace(/([?&]token=)[^&\s)]*/gi, "$1***");

/**
 * Empfängt Positionen über die WebSocket-Schnittstelle von Traccar. Bricht sie
 * ab, verbindet der Feed mit wachsendem Abstand neu und fragt bis dahin die
 * REST-Schnittstelle ab, damit die Lagekarte nicht stehen bleibt.
 */
export function startTraccarFeed(deps: {
  client: Pick<TraccarClient, "positions" | "sessionCookie" | "forgetSession">;
  socketUrl: string;
  openSocket: (url: string, cookie: string) => SocketLike;
  onPositions: (positions: TraccarPosition[]) => Promise<void>;
  log: (message: string, error?: unknown) => void;
}): TraccarFeed {
  const { client, log } = deps;
  const newest = new Map<number, TraccarPosition>();
  let stopped = false;
  let socket: SocketLike | null = null;
  let open = false;
  let backoff = BACKOFF_START_MS;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let problem: string | null = null;

  // Ins Log nur, wenn sich etwas ändert: Ein Traccar, das stundenlang nicht
  // erreichbar ist, soll das Log nicht im Takt der Versuche füllen.
  function failed(error: unknown) {
    const description = describeError(error);
    if (description !== problem) {
      log(`Traccar nicht erreichbar: ${description}`);
    }
    problem = description;
  }

  function reached() {
    if (problem !== null) log("Traccar wieder erreichbar.");
    problem = null;
  }

  async function deliver(positions: TraccarPosition[]) {
    if (positions.length === 0) return;
    for (const p of positions) {
      const known = newest.get(p.deviceId);
      if (!known || known.fixTime < p.fixTime) newest.set(p.deviceId, p);
    }
    try {
      await deps.onPositions(positions);
    } catch (error) {
      log("Traccar-Positionen nicht übernommen:", error);
    }
  }

  async function connect() {
    if (stopped) return;
    let cookie: string;
    try {
      cookie = await client.sessionCookie();
    } catch (error) {
      failed(error);
      lost();
      return;
    }
    if (stopped) return;
    const ws = deps.openSocket(deps.socketUrl, cookie);
    socket = ws;
    let opened = false;
    ws.addEventListener("open", () => {
      opened = true;
      open = true;
      backoff = BACKOFF_START_MS;
      reached();
      stopPolling();
    });
    ws.addEventListener("message", (event) => {
      let message: unknown;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (typeof message === "object" && message !== null) {
        void deliver(
          parsePositions((message as { positions?: unknown }).positions),
        );
      }
    });
    const drop = () => {
      if (socket !== ws || stopped) return;
      socket = null;
      open = false;
      ws.close();
      // Ohne Handshake ist oft die Sitzung abgelaufen.
      if (!opened) client.forgetSession();
      lost();
    };
    ws.addEventListener("close", drop);
    // Node meldet einen gescheiterten Handshake nur mit "error", ohne "close".
    ws.addEventListener("error", drop);
  }

  function lost() {
    startPolling();
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
  }

  async function poll() {
    let positions: TraccarPosition[];
    try {
      positions = await client.positions();
    } catch (error) {
      failed(error);
      return;
    }
    reached();
    await deliver(positions);
  }

  function startPolling() {
    if (pollTimer || stopped) return;
    void poll();
    pollTimer = setInterval(poll, POLL_INTERVAL_MS);
  }

  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = undefined;
  }

  void connect();

  return {
    stop() {
      stopped = true;
      clearTimeout(reconnectTimer);
      stopPolling();
      socket?.close();
      socket = null;
      open = false;
    },
    connected: () => open,
    latest: (deviceId) => newest.get(deviceId),
    problem: () => problem,
  };
}
