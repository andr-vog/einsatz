import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";
import type { TraccarPosition } from "./traccar-assignments";
import {
  BACKOFF_MAX_MS,
  BACKOFF_START_MS,
  describeError,
  POLL_INTERVAL_MS,
  type SocketLike,
  startTraccarFeed,
  type TraccarFeed,
} from "./traccar-feed";

type Listener = (event: { data?: unknown }) => void;

class FakeSocket implements SocketLike {
  listeners = new Map<string, Listener[]>();
  closed = false;
  constructor(
    readonly url: string,
    readonly cookie: string,
  ) {}
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string, event: { data?: unknown } = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  close() {
    this.closed = true;
  }
}

const raw = (deviceId: number, latitude: number, fixTime: string) => ({
  deviceId,
  latitude,
  longitude: 10,
  fixTime,
});

let sockets: FakeSocket[];
let delivered: TraccarPosition[][];
let client: {
  positions: Mock<() => Promise<TraccarPosition[]>>;
  sessionCookie: Mock<() => Promise<string>>;
  forgetSession: Mock<() => void>;
};
let logged: unknown[][];
let feed: TraccarFeed | undefined;

function start() {
  feed = startTraccarFeed({
    client,
    socketUrl: "wss://traccar.example/api/socket",
    openSocket: (url, cookie) => {
      const socket = new FakeSocket(url, cookie);
      sockets.push(socket);
      return socket;
    },
    onPositions: async (positions) => {
      delivered.push(positions);
    },
    log: (...args) => {
      logged.push(args);
    },
  });
  return feed;
}

const current = () => sockets.at(-1) as FakeSocket;

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  delivered = [];
  logged = [];
  client = {
    positions: vi.fn(async (): Promise<TraccarPosition[]> => []),
    sessionCookie: vi.fn(async () => "JSESSIONID=s1"),
    forgetSession: vi.fn(),
  };
});

afterEach(() => {
  feed?.stop();
  feed = undefined;
  vi.useRealTimers();
});

describe("startTraccarFeed", () => {
  it("opens the WebSocket with the session cookie", async () => {
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(current()).toMatchObject({
      url: "wss://traccar.example/api/socket",
      cookie: "JSESSIONID=s1",
    });
  });

  it("hands on the positions the WebSocket pushes", async () => {
    start();
    await vi.advanceTimersByTimeAsync(0);
    current().emit("open");
    current().emit("message", {
      data: JSON.stringify({
        positions: [raw(7, 53.5, "2026-07-01T10:00:00Z")],
        devices: [{ id: 7 }],
      }),
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(delivered).toEqual([
      [
        {
          deviceId: 7,
          lat: 53.5,
          lng: 10,
          fixTime: new Date("2026-07-01T10:00:00Z"),
        },
      ],
    ]);
    expect(feed?.connected()).toBe(true);
  });

  it("ignores messages without positions or that are no JSON", async () => {
    start();
    await vi.advanceTimersByTimeAsync(0);
    current().emit("open");
    current().emit("message", { data: JSON.stringify({ devices: [] }) });
    current().emit("message", { data: "{kaputt" });
    await vi.advanceTimersByTimeAsync(0);
    expect(delivered).toEqual([]);
  });

  it("reconnects with a growing backoff and polls REST meanwhile", async () => {
    client.positions.mockResolvedValue([
      {
        deviceId: 7,
        lat: 53.5,
        lng: 10,
        fixTime: new Date("2026-07-01T10:00:00Z"),
      },
    ]);
    start();
    await vi.advanceTimersByTimeAsync(0);
    current().emit("open");
    current().emit("close");
    expect(feed?.connected()).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(client.positions).toHaveBeenCalledTimes(1);
    expect(delivered).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS);
    expect(sockets).toHaveLength(2);
    current().emit("close");
    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS);
    expect(sockets).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS);
    expect(sockets).toHaveLength(3);

    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(client.positions.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("caps the backoff", async () => {
    start();
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 10; i++) {
      current().emit("close");
      await vi.advanceTimersByTimeAsync(BACKOFF_MAX_MS);
    }
    const count = sockets.length;
    current().emit("close");
    await vi.advanceTimersByTimeAsync(BACKOFF_MAX_MS);
    expect(sockets).toHaveLength(count + 1);
  });

  it("stops polling once the WebSocket is back and resets the backoff", async () => {
    start();
    await vi.advanceTimersByTimeAsync(0);
    current().emit("close");
    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS);
    current().emit("close");
    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS * 2);
    current().emit("open");
    const polls = client.positions.mock.calls.length;

    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(client.positions).toHaveBeenCalledTimes(polls);

    current().emit("close");
    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS);
    expect(sockets).toHaveLength(4);
  });

  it("treats an error without close as a lost connection, as Node does on a failed handshake", async () => {
    start();
    await vi.advanceTimersByTimeAsync(0);
    const failed = current();
    failed.emit("error");
    expect(failed.closed).toBe(true);
    expect(client.forgetSession).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(client.positions).toHaveBeenCalledTimes(1);

    failed.emit("close");
    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS);
    expect(sockets).toHaveLength(2);
  });

  it("logs in anew when the WebSocket closes before it opened", async () => {
    start();
    await vi.advanceTimersByTimeAsync(0);
    current().emit("close");
    expect(client.forgetSession).toHaveBeenCalledTimes(1);
  });

  it("keeps trying when Traccar refuses the login or REST fails", async () => {
    client.sessionCookie.mockRejectedValueOnce(new Error("abgelehnt"));
    client.positions.mockRejectedValue(new Error("weg"));
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS);
    expect(sockets).toHaveLength(1);
    expect(logged.length).toBeGreaterThan(0);
  });

  it("names the problem while Traccar cannot be reached and forgets it once it can", async () => {
    client.sessionCookie.mockRejectedValue(
      new Error("Traccar-Anmeldung abgelehnt (400)."),
    );
    client.positions.mockRejectedValue(
      new Error("Traccar-Anmeldung abgelehnt (400)."),
    );
    start();
    expect(feed?.problem()).toBeNull();
    await vi.advanceTimersByTimeAsync(0);
    expect(feed?.problem()).toBe("Traccar-Anmeldung abgelehnt (400).");

    client.sessionCookie.mockResolvedValue("JSESSIONID=s2");
    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS);
    current().emit("open");
    expect(feed?.problem()).toBeNull();
  });

  it("forgets the problem once polling REST works again", async () => {
    client.sessionCookie.mockRejectedValueOnce(new Error("abgelehnt"));
    client.positions.mockRejectedValueOnce(new Error("abgelehnt"));
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(feed?.problem()).toBe("abgelehnt");
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(feed?.problem()).toBeNull();
  });

  it("names the cause of a failed request, such as an unknown host", async () => {
    const failed = new TypeError("fetch failed", {
      cause: new Error("getaddrinfo ENOTFOUND traccar.invalid"),
    });
    client.sessionCookie.mockRejectedValue(failed);
    client.positions.mockRejectedValue(failed);
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(feed?.problem()).toBe(
      "fetch failed (getaddrinfo ENOTFOUND traccar.invalid)",
    );
  });

  it("logs a lasting problem once, not on every attempt, and when it is over", async () => {
    client.sessionCookie.mockRejectedValue(new Error("abgelehnt"));
    client.positions.mockRejectedValue(new Error("abgelehnt"));
    start();
    await vi.advanceTimersByTimeAsync(5 * BACKOFF_MAX_MS);
    expect(logged).toEqual([["Traccar nicht erreichbar: abgelehnt"]]);

    client.sessionCookie.mockResolvedValue("JSESSIONID=s2");
    await vi.advanceTimersByTimeAsync(BACKOFF_MAX_MS);
    current().emit("open");
    expect(logged.at(-1)).toEqual(["Traccar wieder erreichbar."]);
    expect(logged).toHaveLength(2);
  });

  it("remembers the newest position per device", async () => {
    start();
    await vi.advanceTimersByTimeAsync(0);
    current().emit("message", {
      data: JSON.stringify({
        positions: [
          raw(7, 53.6, "2026-07-01T10:01:00Z"),
          raw(7, 53.5, "2026-07-01T10:00:00Z"),
        ],
      }),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(feed?.latest(7)?.lat).toBe(53.6);
    expect(feed?.latest(8)).toBeUndefined();
  });

  it("does nothing more once stopped", async () => {
    start();
    await vi.advanceTimersByTimeAsync(0);
    const socket = current();
    feed?.stop();
    expect(socket.closed).toBe(true);
    socket.emit("close");
    await vi.advanceTimersByTimeAsync(BACKOFF_MAX_MS + POLL_INTERVAL_MS);
    expect(sockets).toHaveLength(1);
    expect(client.positions).not.toHaveBeenCalled();
  });
});

describe("describeError", () => {
  it("names the error and its cause", () => {
    expect(
      describeError(
        new Error("fetch failed", { cause: new Error("ENOTFOUND traccar") }),
      ),
    ).toBe("fetch failed (ENOTFOUND traccar)");
  });

  it("masks a token that a URL in the message carries", () => {
    const error = new Error(
      "fetch failed for https://traccar.example/api/session?token=SECRET42&x=1",
      {
        cause: new Error(
          "bad https://traccar.example/api/session?token=SECRET42",
        ),
      },
    );
    const text = describeError(error);
    expect(text).not.toContain("SECRET42");
    expect(text).toContain("token=***");
  });
});
