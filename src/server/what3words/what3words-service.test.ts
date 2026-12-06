import { format } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { geocodeGate } from "@/server/geocoder/geocode-service";
import {
  forgetServiceKeys,
  setServiceKey,
} from "@/server/settings/service-keys";
import { freshDb } from "@/test/db";
import {
  type What3WordsClient,
  What3WordsError,
  type What3WordsSquare,
} from "./what3words";
import {
  positionOf,
  WHAT3WORDS_NOT_CONFIGURED,
  what3wordsClient,
  what3wordsGate,
  what3wordsProblem,
  wordsAt,
} from "./what3words-service";

const SQUARE: What3WordsSquare = {
  words: "gefüllt.kleiner.nachmittag",
  nearestPlace: "Hamburg",
  lat: 53.55108,
  lng: 9.993684,
};
const HAMBURG = { lat: 53.55108, lng: 9.99368 };

function fakeClient(
  answer: () => Promise<What3WordsSquare> = async () => SQUARE,
): What3WordsClient & {
  wordsAt: ReturnType<typeof vi.fn>;
  positionOf: ReturnType<typeof vi.fn>;
} {
  return { wordsAt: vi.fn(answer), positionOf: vi.fn(answer) };
}

const failingWith = (error: unknown) =>
  fakeClient(async () => {
    throw error;
  });

beforeEach(() => what3wordsGate.reset());
afterEach(() => {
  forgetServiceKeys();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("wordsAt", () => {
  it("gives the three words of a point", async () => {
    const client = fakeClient();
    expect(await wordsAt(HAMBURG, client)).toEqual({ square: SQUARE });
    expect(client.wordsAt).toHaveBeenCalledWith(HAMBURG);
  });

  it.each<[unknown, string]>([
    [{ lat: 91, lng: 0 }, "a latitude beyond 90°"],
    [{ lat: 0, lng: 180.5 }, "a longitude beyond 180°"],
    [{ lat: Number.NaN, lng: 0 }, "NaN"],
    [{ lat: "53", lng: "9" }, "text"],
    [null, "nothing"],
    ["53.5, 9.9", "a string"],
  ])("asks nothing for %j (%s)", async (position) => {
    const client = fakeClient();
    expect(await wordsAt(position, client)).toEqual({
      error: "Ungültige Koordinaten.",
    });
    expect(client.wordsAt).not.toHaveBeenCalled();
  });

  it("says that What3Words is not set up, without a client", async () => {
    expect(await wordsAt(HAMBURG, null)).toEqual({
      error: WHAT3WORDS_NOT_CONFIGURED,
    });
    expect(WHAT3WORDS_NOT_CONFIGURED).toBe(
      "What3Words ist nicht eingerichtet.",
    );
  });
});

describe("positionOf", () => {
  it("gives the point of three words, asking with them normalised", async () => {
    const client = fakeClient();
    expect(await positionOf("///Gefüllt.Kleiner.Nachmittag", client)).toEqual({
      square: SQUARE,
    });
    expect(client.positionOf).toHaveBeenCalledWith(
      "gefüllt.kleiner.nachmittag",
    );
  });

  it.each<[unknown, string]>([
    ["gefüllt.kleiner", "two words"],
    ["Hauptstraße 5", "an address"],
    [`///${"a".repeat(80)}.b.c`, "too long"],
    [12, "a number"],
  ])("asks nothing for %j (%s)", async (words) => {
    const client = fakeClient();
    expect(await positionOf(words, client)).toEqual({
      error: "Keine What3Words-Adresse.",
    });
    expect(client.positionOf).not.toHaveBeenCalled();
  });

  it("says that What3Words is not set up, without a client", async () => {
    expect(await positionOf("a.b.c", null)).toEqual({
      error: WHAT3WORDS_NOT_CONFIGURED,
    });
  });
});

describe("rate limit", () => {
  it("lets one request through at a time and refuses the next at once", async () => {
    const client = fakeClient();
    await wordsAt(HAMBURG, client);
    expect(await positionOf("a.b.c", client)).toEqual({
      error: "What3Words: zu viele Anfragen, bitte gleich noch einmal.",
    });
    expect(client.positionOf).not.toHaveBeenCalled();
    what3wordsGate.reset();
    expect(await positionOf("a.b.c", client)).toEqual({ square: SQUARE });
  });

  it("is a gate of its own, apart from the address search's", async () => {
    geocodeGate.reset();
    geocodeGate.tryAcquire();
    expect(await wordsAt(HAMBURG, fakeClient())).toEqual({ square: SQUARE });
    geocodeGate.reset();
  });

  it("does not count a request refused for its input", async () => {
    const client = fakeClient();
    await wordsAt({ lat: 91, lng: 0 }, client);
    expect(await wordsAt(HAMBURG, client)).toEqual({ square: SQUARE });
  });
});

describe("when What3Words fails", () => {
  function captureWarnings() {
    const lines: string[] = [];
    vi.spyOn(console, "warn").mockImplementation((...args) => {
      lines.push(format(...args));
    });
    return lines;
  }

  it.each([
    ["BadWords", "Diese drei Wörter kennt What3Words nicht."],
    ["BadCoordinates", "Ungültige Koordinaten."],
    [
      "QuotaExceeded",
      "What3Words lehnt die Anfrage ab (Kontingent oder Tarif).",
    ],
    ["InvalidKey", "What3Words lehnt den Schlüssel ab."],
    ["HTTP 502", "What3Words ist gerade nicht erreichbar."],
  ])(
    "answers the code %s with a short hint and logs the code",
    async (code, hint) => {
      const warnings = captureWarnings();
      expect(
        await positionOf("a.b.c", failingWith(new What3WordsError(code))),
      ).toEqual({ error: hint });
      expect(warnings).toEqual([`What3Words-Anfrage gescheitert: ${code}`]);
    },
  );

  it("answers an unreachable service without crashing", async () => {
    const warnings = captureWarnings();
    expect(
      await wordsAt(HAMBURG, failingWith(new TypeError("fetch failed"))),
    ).toEqual({ error: "What3Words ist gerade nicht erreichbar." });
    expect(warnings).toEqual(["What3Words-Anfrage gescheitert: TypeError"]);
  });

  it("names the key in no answer and no log, whatever the service sends", async () => {
    const key = "SECRET42";
    vi.stubEnv("W3W_API_KEY", key);
    const requests: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: RequestInfo | URL) => {
        requests.push(String(url));
        return Response.json(
          { error: { code: "QuotaExceeded", message: `no quota for ${key}` } },
          { status: 402 },
        );
      }),
    );
    const warnings = captureWarnings();

    const answers = [await wordsAt(HAMBURG)];
    what3wordsGate.reset();
    answers.push(await positionOf("a.b.c"));

    expect(requests).toHaveLength(2);
    expect(JSON.stringify([answers, warnings, requests])).not.toContain(key);
  });
});

describe("what3wordsProblem", () => {
  it("says that the key is missing", () => {
    vi.stubEnv("W3W_API_KEY", "");
    expect(what3wordsProblem()).toBe(
      "What3Words ist nicht eingerichtet: Schlüssel fehlt (unter Einstellungen hinterlegen oder W3W_API_KEY setzen). Alles andere funktioniert ohne.",
    );
    vi.stubEnv("W3W_API_KEY", "   ");
    expect(what3wordsProblem()).not.toBeNull();
  });

  it("takes the key stored in the Einstellungen", async () => {
    vi.stubEnv("W3W_API_KEY", "");
    await setServiceKey(await freshDb(), "W3W_API_KEY", "SECRET42", "chef");
    expect(what3wordsProblem()).toBeNull();
    expect(what3wordsClient()).not.toBeNull();
  });

  it("has nothing to say with a key, and does not name it", () => {
    vi.stubEnv("W3W_API_KEY", "SECRET42");
    expect(what3wordsProblem()).toBeNull();
  });
});
