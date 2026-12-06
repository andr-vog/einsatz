import { describe, expect, it, vi } from "vitest";
import {
  type ChannelLike,
  DASHBOARD_WINDOW_NAME,
  GONE_AFTER_MS,
  HEARTBEAT_MS,
  isWindowMessage,
  MAP_WINDOW_NAME,
  openDashboardWindow,
  openMapWindow,
  openWindowLink,
  type WindowLinkOptions,
} from "./window-link";

/** Ein Kanal mit mehreren Fenstern, wie BroadcastChannel: nie an sich selbst. */
function fakeBus() {
  const members = new Set<{
    listener?: (event: { data: unknown }) => void;
  }>();
  const sent: unknown[] = [];
  const channel = (): ChannelLike => {
    const member: { listener?: (event: { data: unknown }) => void } = {};
    members.add(member);
    return {
      postMessage: (data) => {
        sent.push(data);
        for (const other of members) {
          if (other !== member) other.listener?.({ data });
        }
      },
      addEventListener: (_, listener) => {
        member.listener = listener;
      },
      close: () => members.delete(member),
    };
  };
  return { channel, sent };
}

/** Eine Uhr und Intervalle zum Weiterdrehen von Hand. */
function fakeTime() {
  let time = 1_000_000;
  const timers = new Set<{ fn: () => void; ms: number; next: number }>();
  return {
    now: () => time,
    setInterval: (fn: () => void, ms: number) => {
      const timer = { fn, ms, next: time + ms };
      timers.add(timer);
      return timer;
    },
    clearInterval: (handle: unknown) => {
      timers.delete(handle as never);
    },
    advance(ms: number) {
      const until = time + ms;
      for (;;) {
        const due = [...timers]
          .filter((t) => t.next <= until)
          .sort((a, b) => a.next - b.next)[0];
        if (!due) break;
        time = due.next;
        due.next += due.ms;
        due.fn();
      }
      time = until;
    },
  };
}

function setup() {
  const bus = fakeBus();
  const time = fakeTime();
  const open = (
    options: Omit<
      WindowLinkOptions,
      "channel" | "now" | "setInterval" | "clearInterval"
    >,
  ) =>
    openWindowLink({
      ...options,
      channel: bus.channel(),
      now: time.now,
      setInterval: time.setInterval,
      clearInterval: time.clearInterval,
    });
  return { bus, time, open };
}

describe("openWindowLink", () => {
  it("lets a freshly opened map window and the main window know each other at once", () => {
    const { open } = setup();
    const mainPeer = vi.fn();
    const mapPeer = vi.fn();
    const main = open({
      role: "main",
      frameOperationId: "op-1",
      onPeerChange: mainPeer,
    });
    const map = open({
      role: "map",
      frameOperationId: "op-1",
      onPeerChange: mapPeer,
    });

    expect(main.peer()).toEqual({ open: true, frameOperationId: "op-1" });
    expect(map.peer()).toEqual({ open: true, frameOperationId: "op-1" });
    expect(mainPeer).toHaveBeenCalledWith({
      open: true,
      frameOperationId: "op-1",
    });
    expect(mapPeer).toHaveBeenCalledWith({
      open: true,
      frameOperationId: "op-1",
    });
  });

  it("counts a window as gone a few seconds after its last sign of life", () => {
    const { open, time } = setup();
    const mainPeer = vi.fn();
    const main = open({
      role: "main",
      frameOperationId: "op-1",
      onPeerChange: mainPeer,
    });
    const map = open({ role: "map", frameOperationId: "op-1" });

    time.advance(HEARTBEAT_MS * 3);
    expect(main.peer().open).toBe(true);

    map.close();
    time.advance(GONE_AFTER_MS + HEARTBEAT_MS);

    expect(main.peer().open).toBe(false);
    expect(mainPeer).toHaveBeenLastCalledWith({
      open: false,
      frameOperationId: "op-1",
    });
  });

  it("tells the map window when the main window shows another Rahmeneinsatz", () => {
    const { open } = setup();
    const mapPeer = vi.fn();
    open({ role: "map", frameOperationId: "op-1", onPeerChange: mapPeer });
    const first = open({ role: "main", frameOperationId: "op-1" });
    first.close();

    open({ role: "main", frameOperationId: "op-2" });

    expect(mapPeer).toHaveBeenLastCalledWith({
      open: true,
      frameOperationId: "op-2",
    });
  });

  it("ignores signs of life of its own role, e.g. a second main window", () => {
    const { open } = setup();
    const main = open({ role: "main", frameOperationId: "op-1" });
    open({ role: "main", frameOperationId: "op-1" });

    expect(main.peer().open).toBe(false);
  });

  it("lets a Dashboard-Fenster follow the main window without the main window taking it for a map window", () => {
    const { open } = setup();
    const mainPeer = vi.fn();
    const main = open({
      role: "main",
      frameOperationId: "op-1",
      onPeerChange: mainPeer,
    });
    const dashboard = open({ role: "dashboard", frameOperationId: "" });
    const map = open({ role: "map", frameOperationId: "op-1" });
    map.close();

    expect(dashboard.peer()).toEqual({ open: true, frameOperationId: "op-1" });
    expect(main.peer().frameOperationId).toBe("op-1");
    expect(mainPeer).toHaveBeenCalledTimes(1);
  });

  it("answers a Dashboard-Fenster opened after the main window at once", () => {
    const { open, time } = setup();
    open({ role: "main", frameOperationId: "op-1" });
    time.advance(HEARTBEAT_MS / 2);
    const dashboard = open({ role: "dashboard", frameOperationId: "" });

    expect(dashboard.peer()).toEqual({ open: true, frameOperationId: "op-1" });
  });

  it("does not let a map window follow a Dashboard-Fenster", () => {
    const { open } = setup();
    const map = open({ role: "map", frameOperationId: "" });
    open({ role: "dashboard", frameOperationId: "op-1" });

    expect(map.peer().open).toBe(false);
  });

  it("lets a Dashboard-Fenster open an Einsatz in the main window", () => {
    const { open } = setup();
    const onMessage = vi.fn();
    open({ role: "main", frameOperationId: "op-1", onMessage });
    const dashboard = open({ role: "dashboard", frameOperationId: "op-1" });

    dashboard.send({
      kind: "open-incident",
      frameOperationId: "op-1",
      number: 3,
    });

    expect(onMessage).toHaveBeenCalledWith({
      kind: "open-incident",
      frameOperationId: "op-1",
      number: 3,
    });
  });

  it("delivers orders only for its own Rahmeneinsatz", () => {
    const { open } = setup();
    const onMessage = vi.fn();
    open({ role: "map", frameOperationId: "op-1", onMessage });
    const main = open({ role: "main", frameOperationId: "op-1" });

    main.send({ kind: "show", frameOperationId: "op-1", lat: 48.9, lng: 9.2 });
    main.send({ kind: "show", frameOperationId: "op-2", lat: 1, lng: 2 });

    expect(onMessage.mock.calls).toEqual([
      [{ kind: "show", frameOperationId: "op-1", lat: 48.9, lng: 9.2 }],
    ]);
  });

  it("sends nothing after closing", () => {
    const { open, bus, time } = setup();
    const link = open({ role: "main", frameOperationId: "op-1" });
    link.close();
    const before = bus.sent.length;

    link.send({ kind: "open-incident", frameOperationId: "op-1", number: 3 });
    time.advance(HEARTBEAT_MS * 3);

    expect(bus.sent).toHaveLength(before);
  });
});

describe("isWindowMessage", () => {
  it.each([
    [{ kind: "alive", role: "map", frameOperationId: "x" }, true],
    [{ kind: "alive", role: "dashboard", frameOperationId: "x" }, true],
    [{ kind: "show", frameOperationId: "x", lat: 1, lng: 2 }, true],
    [{ kind: "open-incident", frameOperationId: "x", number: 3 }, true],
    [
      { kind: "create-incident-at", frameOperationId: "x", lat: 1, lng: 2 },
      true,
    ],
    [{ kind: "alive", role: "admin", frameOperationId: "x" }, false],
    [{ kind: "show", frameOperationId: "x", lat: Number.NaN, lng: 2 }, false],
    [{ kind: "open-incident", frameOperationId: "x", number: 1.5 }, false],
    [{ kind: "show", lat: 1, lng: 2 }, false],
    [{ kind: "delete-everything", frameOperationId: "x" }, false],
    ["alive", false],
    [null, false],
  ])("accepts %j: %s", (data, expected) => {
    expect(isWindowMessage(data)).toBe(expected);
  });
});

describe("openMapWindow", () => {
  const fakeWindow = (href: string) => ({
    location: { href },
    focus: vi.fn(),
  });

  it("opens the map of the Rahmeneinsatz in a new window under a fixed name", () => {
    const created = fakeWindow("about:blank");
    const open = vi.fn(() => created as unknown as Window);

    openMapWindow("op-1", open);

    expect(open).toHaveBeenCalledWith("", MAP_WINDOW_NAME);
    expect(created.location.href).toBe("/rahmeneinsaetze/op-1/karte");
    expect(created.focus).toHaveBeenCalled();
  });

  it("opens the Lagekarte without Rahmeneinsatz from the Lageführung", () => {
    const created = fakeWindow("about:blank");

    openMapWindow(null, () => created as unknown as Window);

    expect(created.location.href).toBe("/karte");
  });

  it("brings an open map window to the front without reloading it", () => {
    const existing = fakeWindow("http://localhost/rahmeneinsaetze/op-1/karte");
    openMapWindow("op-1", () => existing as unknown as Window);

    expect(existing.location.href).toBe(
      "http://localhost/rahmeneinsaetze/op-1/karte",
    );
    expect(existing.focus).toHaveBeenCalled();
  });

  it("does nothing when the browser refuses the window", () => {
    expect(() => openMapWindow("op-1", () => null)).not.toThrow();
  });
});

describe("openDashboardWindow", () => {
  const fakeWindow = (href: string) => ({
    location: { href },
    focus: vi.fn(),
  });

  it("opens the Dashboard-Fenster of the Rahmeneinsatz under its own name", () => {
    const created = fakeWindow("about:blank");
    const open = vi.fn(() => created as unknown as Window);

    openDashboardWindow("op-1", open);

    expect(open).toHaveBeenCalledWith("", DASHBOARD_WINDOW_NAME);
    expect(DASHBOARD_WINDOW_NAME).not.toBe(MAP_WINDOW_NAME);
    expect(created.location.href).toBe("/rahmeneinsaetze/op-1/dashboard");
    expect(created.focus).toHaveBeenCalled();
  });

  it("opens the following Dashboard-Fenster without Rahmeneinsatz", () => {
    const created = fakeWindow("about:blank");
    openDashboardWindow(null, () => created as unknown as Window);
    expect(created.location.href).toBe("/dashboard");
  });

  it("brings an open Dashboard-Fenster to the front without reloading it", () => {
    const existing = fakeWindow("https://x/rahmeneinsaetze/op-1/dashboard");
    openDashboardWindow("op-2", () => existing as unknown as Window);
    expect(existing.location.href).toBe(
      "https://x/rahmeneinsaetze/op-1/dashboard",
    );
    expect(existing.focus).toHaveBeenCalled();
  });
});
