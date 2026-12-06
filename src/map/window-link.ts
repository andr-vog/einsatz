/**
 * Die Verbindung zwischen Hauptfenster und Kartenfenster **eines Rechners**
 * (Spezifikation 17): über einen `BroadcastChannel`, also nur zwischen Fenstern
 * desselben Browsers und Ursprungs, nie über den Server. Es gehen nur IDs,
 * Nummern und Positionen über den Kanal; was angezeigt wird, kommt immer vom
 * Server.
 *
 * Beide Fenster senden alle {@link HEARTBEAT_MS} ein Lebenszeichen mit dem
 * Rahmeneinsatz, den sie zeigen. Ein Fenster gilt als geschlossen, wenn
 * {@link GONE_AFTER_MS} lang keines kam. Sieht ein Fenster das andere zum
 * ersten Mal, antwortet es sofort mit seinem, damit ein frisch geöffnetes
 * Fenster nicht bis zum nächsten Takt wartet.
 */

export const CHANNEL_NAME = "einsatz:fenster";
export const HEARTBEAT_MS = 2_000;
export const GONE_AFTER_MS = 5_000;

/**
 * Hauptfenster, Kartenfenster und Dashboard-Fenster (Spezifikation 23). Das
 * Hauptfenster kennt nur das Kartenfenster; Karten- und Dashboard-Fenster
 * folgen dem Hauptfenster.
 */
export type WindowRole = "main" | "map" | "dashboard";

/** Wessen Lebenszeichen ein Fenster beachtet. */
const PEER_ROLE: Record<WindowRole, WindowRole> = {
  main: "map",
  map: "main",
  dashboard: "main",
};

export type WindowMessage =
  /** Lebenszeichen; `frameOperationId` ist der gezeigte Rahmeneinsatz. */
  | { kind: "alive"; role: WindowRole; frameOperationId: string }
  /** Hauptfenster → Karte: diesen Punkt ins Bild bringen. */
  | { kind: "show"; frameOperationId: string; lat: number; lng: number }
  /** Karte → Hauptfenster: diesen Einsatz öffnen. */
  | { kind: "open-incident"; frameOperationId: string; number: number }
  /** Karte → Hauptfenster: „Einsatz hier anlegen“ an dieser Stelle. */
  | {
      kind: "create-incident-at";
      frameOperationId: string;
      lat: number;
      lng: number;
    };

/** Was ein Fenster vom anderen weiß. */
export interface PeerState {
  /** Ob das andere Fenster offen ist (Lebenszeichen nicht älter als {@link GONE_AFTER_MS}). */
  open: boolean;
  /** Der Rahmeneinsatz, den es zuletzt gemeldet hat. */
  frameOperationId: string | null;
}

/** Der Teil von `BroadcastChannel`, den die Verbindung braucht. */
export interface ChannelLike {
  postMessage(message: unknown): void;
  addEventListener(
    type: "message",
    listener: (event: { data: unknown }) => void,
  ): void;
  close(): void;
}

export interface WindowLinkOptions {
  role: WindowRole;
  frameOperationId: string;
  channel: ChannelLike;
  /** Ein Auftrag des anderen Fensters (alles außer Lebenszeichen). */
  onMessage?: (message: Exclude<WindowMessage, { kind: "alive" }>) => void;
  /** Das andere Fenster ist aufgetaucht, hat gewechselt oder ist weg. */
  onPeerChange?: (peer: PeerState) => void;
  now?: () => number;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
}

export interface WindowLink {
  /** Schickt einen Auftrag an das andere Fenster. */
  send(message: Exclude<WindowMessage, { kind: "alive" }>): void;
  peer(): PeerState;
  close(): void;
}

/** Ob `data` eine Nachricht dieses Kanals ist; alles andere wird ignoriert. */
export function isWindowMessage(data: unknown): data is WindowMessage {
  if (typeof data !== "object" || data === null) return false;
  const m = data as Record<string, unknown>;
  if (typeof m.frameOperationId !== "string") return false;
  const isNumber = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  switch (m.kind) {
    case "alive":
      return m.role === "main" || m.role === "map" || m.role === "dashboard";
    case "show":
    case "create-incident-at":
      return isNumber(m.lat) && isNumber(m.lng);
    case "open-incident":
      return Number.isSafeInteger(m.number);
    default:
      return false;
  }
}

/**
 * Öffnet die Verbindung für ein Fenster. Aufträge kommen nur an, wenn sie den
 * eigenen Rahmeneinsatz betreffen; Lebenszeichen nur vom Gegenüber
 * ({@link PEER_ROLE}): Ein Dashboard-Fenster gilt dem Hauptfenster nicht als
 * Kartenfenster.
 */
export function openWindowLink({
  role,
  frameOperationId,
  channel,
  onMessage,
  onPeerChange,
  now = () => Date.now(),
  setInterval: every = (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: stop = (handle) =>
    globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
}: WindowLinkOptions): WindowLink {
  let lastSeen: number | null = null;
  let peerFrameOperationId: string | null = null;
  let reportedOpen = false;
  let closed = false;

  const alive = () =>
    channel.postMessage({
      kind: "alive",
      role,
      frameOperationId,
    } satisfies WindowMessage);
  const peer = (): PeerState => ({
    open: lastSeen !== null && now() - lastSeen < GONE_AFTER_MS,
    frameOperationId: peerFrameOperationId,
  });
  const report = () => {
    const state = peer();
    reportedOpen = state.open;
    onPeerChange?.(state);
  };

  channel.addEventListener("message", ({ data }) => {
    if (closed || !isWindowMessage(data)) return;
    if (data.kind === "alive") {
      if (data.role !== PEER_ROLE[role]) {
        // Ein Fenster, das diesem folgt, ohne sein Gegenüber zu sein (ein
        // Dashboard-Fenster dem Hauptfenster): sofort antworten, damit es
        // nicht bis zum nächsten Takt wartet.
        if (data.role !== role && PEER_ROLE[data.role] === role) alive();
        return;
      }
      const wasOpen = peer().open;
      const switched = data.frameOperationId !== peerFrameOperationId;
      lastSeen = now();
      peerFrameOperationId = data.frameOperationId;
      if (!wasOpen) alive();
      if (!wasOpen || switched) report();
      return;
    }
    if (data.frameOperationId !== frameOperationId) return;
    onMessage?.(data);
  });

  const timer = every(() => {
    alive();
    if (reportedOpen && !peer().open) report();
  }, HEARTBEAT_MS);
  alive();

  return {
    send: (message) => {
      if (!closed) channel.postMessage(message);
    },
    peer,
    close: () => {
      if (closed) return;
      closed = true;
      stop(timer);
      channel.close();
    },
  };
}

/** Der Name des Kartenfensters: ein zweiter Klick auf „Karte“ findet es wieder. */
export const MAP_WINDOW_NAME = "einsatz-karte";
/** Der Name des Dashboard-Fensters (Spezifikation 23). */
export const DASHBOARD_WINDOW_NAME = "einsatz-dashboard";

type OpenWindow = (url: string, target: string) => Window | null;

const browserOpen: OpenWindow = (url, target) => window.open(url, target);

/**
 * Holt ein offenes Fenster namens `name` nach vorne oder öffnet `url` darin.
 * Nur auf Klick; ein vorhandenes Fenster wird nicht neu geladen.
 */
function openNamedWindow(name: string, url: string, open: OpenWindow): void {
  const existing = open("", name);
  if (!existing) return;
  let blank = true;
  try {
    blank = existing.location.href === "about:blank";
  } catch {
    blank = false;
  }
  if (blank) existing.location.href = url;
  existing.focus();
}

/**
 * Knopf „Karte“: holt ein offenes Kartenfenster nach vorne oder öffnet eines.
 * Nur auf Klick; die App öffnet nie von sich aus ein Fenster. Ein vorhandenes
 * Fenster wird nicht neu geladen, ein neues öffnet die Karte des
 * Rahmeneinsatzes, ohne Rahmeneinsatz (`null`, Lageführung) die Lagekarte.
 */
export function openMapWindow(
  frameOperationId: string | null,
  open: OpenWindow = browserOpen,
): void {
  openNamedWindow(
    MAP_WINDOW_NAME,
    frameOperationId ? `/rahmeneinsaetze/${frameOperationId}/karte` : "/karte",
    open,
  );
}

/**
 * Knopf „Dashboard“ (Spezifikation 23): wie {@link openMapWindow}, für das
 * Dashboard-Fenster; ohne Rahmeneinsatz das folgende `/dashboard`.
 */
export function openDashboardWindow(
  frameOperationId: string | null,
  open: OpenWindow = browserOpen,
): void {
  openNamedWindow(
    DASHBOARD_WINDOW_NAME,
    frameOperationId
      ? `/rahmeneinsaetze/${frameOperationId}/dashboard`
      : "/dashboard",
    open,
  );
}
