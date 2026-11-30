import { describe, expect, it, vi } from "vitest";
import {
  createWhat3WordsApi,
  normalizeWords,
  What3WordsError,
} from "./what3words";

const KEY = "TESTKEY9";

/** A `fetch` that answers with `body` and keeps every request. */
function fakeFetch(status: number, body: unknown) {
  return vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
    Response.json(body, { status }),
  );
}

const SQUARE = {
  country: "DE",
  square: {
    southwest: { lng: 9.993661, lat: 53.551066 },
    northeast: { lng: 9.993706, lat: 53.551093 },
  },
  nearestPlace: "Hamburg",
  coordinates: { lng: 9.993684, lat: 53.55108 },
  words: "gefüllt.kleiner.nachmittag",
  language: "de",
  map: "https://w3w.co/gef%C3%BCllt.kleiner.nachmittag",
};

const requestOf = (fetch: ReturnType<typeof fakeFetch>) => {
  const [url, init] = fetch.mock.calls[0];
  return { url: String(url), headers: new Headers(init?.headers) };
};

describe("createWhat3WordsApi", () => {
  it("asks for the German three words of a point, the key only in a header", async () => {
    const fetch = fakeFetch(200, SQUARE);
    const api = createWhat3WordsApi(KEY, fetch);

    const square = await api.wordsAt({ lat: 53.55108, lng: 9.99368 });

    const { url, headers } = requestOf(fetch);
    expect(url).toBe(
      "https://api.what3words.com/v3/convert-to-3wa?coordinates=53.55108%2C9.99368&language=de&format=json",
    );
    expect(headers.get("X-Api-Key")).toBe(KEY);
    expect(url).not.toContain(KEY);
    expect(square).toEqual({
      words: "gefüllt.kleiner.nachmittag",
      nearestPlace: "Hamburg",
      lat: 53.55108,
      lng: 9.993684,
    });
  });

  it("sends the point to six decimals, about ten centimetres", async () => {
    const fetch = fakeFetch(200, SQUARE);
    await createWhat3WordsApi(KEY, fetch).wordsAt({
      lat: 53.551081234,
      lng: -9.993684567,
    });
    expect(requestOf(fetch).url).toContain(
      "coordinates=53.551081%2C-9.993685&",
    );
  });

  it("asks for the point of three words, the key only in a header", async () => {
    const fetch = fakeFetch(200, SQUARE);
    const api = createWhat3WordsApi(KEY, fetch);

    const square = await api.positionOf("gefüllt.kleiner.nachmittag");

    const { url, headers } = requestOf(fetch);
    expect(url).toBe(
      "https://api.what3words.com/v3/convert-to-coordinates?words=gef%C3%BCllt.kleiner.nachmittag&format=json",
    );
    expect(headers.get("X-Api-Key")).toBe(KEY);
    expect(square.lat).toBe(53.55108);
  });

  it("names the error code of a refusal, never the key or the server's text", async () => {
    const fetch = fakeFetch(402, {
      error: { code: "QuotaExceeded", message: `Quota for ${KEY} exceeded` },
    });
    const error = await createWhat3WordsApi(KEY, fetch)
      .wordsAt({ lat: 53.5, lng: 9.9 })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(What3WordsError);
    expect((error as What3WordsError).code).toBe("QuotaExceeded");
    expect(String(error)).not.toContain(KEY);
    expect(String(error)).not.toContain("Quota for");
  });

  it("names the HTTP status when a refusal has no error code", async () => {
    const fetch = vi.fn(
      async () => new Response("Bad Gateway", { status: 502 }),
    );
    const error = await createWhat3WordsApi(KEY, fetch)
      .positionOf("a.b.c")
      .catch((e: unknown) => e);
    expect((error as What3WordsError).code).toBe("HTTP 502");
  });

  it("refuses an answer without words and coordinates", async () => {
    const fetch = fakeFetch(200, { words: "a.b.c" });
    const error = await createWhat3WordsApi(KEY, fetch)
      .positionOf("a.b.c")
      .catch((e: unknown) => e);
    expect((error as What3WordsError).code).toBe("BadResponse");
  });
});

describe("normalizeWords", () => {
  it.each([
    ["///gefüllt.kleiner.nachmittag", "gefüllt.kleiner.nachmittag"],
    ["  Filled.Count.Soap ", "filled.count.soap"],
    ["///INDEX.HOME.RAFT", "index.home.raft"],
  ])("reads %j as %j", (text, words) => {
    expect(normalizeWords(text)).toBe(words);
  });

  it.each<[unknown, string]>([
    ["filled.count", "two words"],
    ["filled.count.soap.more", "four words"],
    ["filled.count.53", "a number"],
    ["filled count soap", "spaces"],
    [`///${"a".repeat(80)}.b.c`, "too long"],
    [12, "a number instead of text"],
    [null, "nothing"],
  ])("refuses %j (%s)", (text) => {
    expect(normalizeWords(text)).toBeNull();
  });
});
