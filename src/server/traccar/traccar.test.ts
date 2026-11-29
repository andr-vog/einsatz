import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { createMapSymbol } from "@/server/mapsymbols/map-symbols";
import { freshDb } from "@/test/db";
import { liveEventsFor } from "@/test/live-events";
import {
  publishStaleTrackers,
  publishTraccarPositions,
  socketUrlOf,
  startTraccar,
  stopTraccar,
  traccar,
  traccarConfigProblem,
  traccarProblem,
} from "./traccar";
import {
  applyTraccarPositions,
  assignTraccarDevice,
} from "./traccar-assignments";

// Die Tests sollen nicht davon abhängen, ob die Umgebung, in der sie laufen,
// selbst einen Traccar-Zugang gesetzt hat.
beforeEach(() => {
  for (const name of [
    "TRACCAR_URL",
    "TRACCAR_TOKEN",
    "TRACCAR_USER",
    "TRACCAR_PASSWORD",
  ]) {
    vi.stubEnv(name, "");
  }
});

afterEach(() => {
  stopTraccar();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("startTraccar", () => {
  it("starts nothing without configuration", () => {
    startTraccar();
    expect(traccar()).toBeNull();
  });

  it("starts one feed per process, however often it is called", async () => {
    vi.stubEnv("TRACCAR_URL", "https://traccar.example");
    vi.stubEnv("TRACCAR_TOKEN", "t0k");
    const fetchImpl = vi.fn(async () => new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetchImpl);
    vi.spyOn(console, "warn").mockImplementation(() => {});

    startTraccar();
    const first = traccar();
    startTraccar();

    expect(first).not.toBeNull();
    expect(traccar()).toBe(first);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
  });
});

describe("startTraccar with half a configuration", () => {
  it("leaves Traccar off and warns clearly, without stopping the server", () => {
    vi.stubEnv("TRACCAR_URL", "https://traccar.example");
    vi.stubEnv("TRACCAR_TOKEN", "");
    vi.stubEnv("TRACCAR_USER", "");
    vi.stubEnv("TRACCAR_PASSWORD", "");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const exit = vi.spyOn(process, "exit");

    startTraccar();

    expect(traccar()).toBeNull();
    expect(exit).not.toHaveBeenCalled();
    expect(String(warn.mock.calls[0])).toMatch(
      /Traccar bleibt aus: .*TRACCAR_TOKEN/,
    );
  });
});

describe("traccarConfigProblem", () => {
  it("names what is wrong with half a configuration", () => {
    vi.stubEnv("TRACCAR_URL", "https://traccar.example");
    vi.stubEnv("TRACCAR_TOKEN", "");
    vi.stubEnv("TRACCAR_USER", "u");
    vi.stubEnv("TRACCAR_PASSWORD", "");
    expect(traccarConfigProblem()).toBe(
      "TRACCAR_USER ist gesetzt, TRACCAR_PASSWORD fehlt.",
    );
  });

  it("sees no problem without any or with a whole configuration", () => {
    for (const name of [
      "TRACCAR_URL",
      "TRACCAR_TOKEN",
      "TRACCAR_USER",
      "TRACCAR_PASSWORD",
    ]) {
      vi.stubEnv(name, "");
    }
    expect(traccarConfigProblem()).toBeNull();
    vi.stubEnv("TRACCAR_URL", "https://traccar.example");
    vi.stubEnv("TRACCAR_TOKEN", "t0k");
    expect(traccarConfigProblem()).toBeNull();
  });
});

describe("traccarProblem", () => {
  it("is null without Traccar", () => {
    expect(traccarProblem()).toBeNull();
  });

  it("says that Traccar stays off with half a configuration", () => {
    vi.stubEnv("TRACCAR_URL", "https://traccar.example");
    expect(traccarProblem()).toBe(
      "Traccar ist falsch eingerichtet und bleibt aus: Für Traccar fehlt TRACCAR_TOKEN oder TRACCAR_USER mit TRACCAR_PASSWORD.",
    );
  });

  it("says when the running Traccar cannot be reached, and why", async () => {
    vi.stubEnv("TRACCAR_URL", "https://traccar.example");
    vi.stubEnv("TRACCAR_TOKEN", "falsch");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 400 })),
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});

    startTraccar();

    await vi.waitFor(() =>
      expect(traccarProblem()).toBe(
        "Traccar ist nicht erreichbar, es kommen keine Positionen an: Traccar-Anmeldung abgelehnt (400).",
      ),
    );
  });
});

describe("socketUrlOf", () => {
  it.each([
    ["https://traccar.example", "wss://traccar.example/api/socket"],
    ["http://traccar:8082", "ws://traccar:8082/api/socket"],
  ])("turns %s into %s", (url, socket) => {
    expect(socketUrlOf(url)).toBe(socket);
  });
});

describe("publishTraccarPositions", () => {
  it("tells the open views of every Rahmeneinsatz that moved", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const symbol = await createMapSymbol(db, {
      frameOperationId: op.id,
      composition: { grundzeichen: "kraftfahrzeug-landgebunden" },
      lat: 1,
      lng: 2,
    });
    await assignTraccarDevice(
      db,
      op.id,
      symbol.id,
      { id: 7, name: "GPS" },
      "anna",
    );

    const { events } = await liveEventsFor(op.id, () =>
      publishTraccarPositions(db, [
        {
          deviceId: 7,
          lat: 53.5,
          lng: 10,
          fixTime: new Date("2026-07-01T10:00:00Z"),
        },
      ]),
    );

    expect(events).toBe(1);
  });
});

describe("publishStaleTrackers", () => {
  it("tells the open views of every Rahmeneinsatz whose tracker went stale", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const symbol = await createMapSymbol(db, {
      frameOperationId: op.id,
      composition: { grundzeichen: "kraftfahrzeug-landgebunden" },
      lat: 1,
      lng: 2,
    });
    await assignTraccarDevice(
      db,
      op.id,
      symbol.id,
      { id: 7, name: "GPS" },
      "anna",
    );
    const fixTime = new Date("2026-07-01T10:00:00Z");
    await applyTraccarPositions(
      db,
      [{ deviceId: 7, lat: 53.5, lng: 10, fixTime }],
      fixTime,
    );

    const { events } = await liveEventsFor(op.id, () =>
      publishStaleTrackers(db, new Date("2026-07-01T10:04:00Z")),
    );

    expect(events).toBe(1);
  });
});
