import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  geocodeGate,
  geocodeQuery,
  geocodeQueryForTokenLink,
  nearestAddress,
  tokenLinkGeocodeGate,
} from "./geocode-service";
import type { Geocoder } from "./geocoder";

const hamburg = () => ({
  geocode: vi.fn(async () => [{ label: "Hamburg", lat: 53.55, lng: 9.99 }]),
  reverse: vi.fn(async () => null),
});

describe("geocodeQuery", () => {
  beforeEach(() => geocodeGate.reset());

  it("returns the geocoder hits for a query worth geocoding", async () => {
    const geocoder: Geocoder = {
      geocode: vi.fn(async () => [{ label: "Hamburg", lat: 53.55, lng: 9.99 }]),
      reverse: vi.fn(),
    };
    expect(await geocodeQuery("Hamburg", geocoder)).toEqual([
      { label: "Hamburg", lat: 53.55, lng: 9.99 },
    ]);
  });

  it("hands a valid point to prefer nearby hits on, and drops an invalid one", async () => {
    const geocoder = hamburg();
    await geocodeQuery("Hamburg", geocoder, { lat: 53.5, lng: 10 });
    geocodeGate.reset();
    await geocodeQuery("Hamburg", geocoder, { lat: 91, lng: 10 });
    geocodeGate.reset();
    await geocodeQuery("Hamburg", geocoder, "Mitte" as never);

    expect(geocoder.geocode.mock.calls).toEqual([
      ["Hamburg", { lat: 53.5, lng: 10 }],
      ["Hamburg", undefined],
      ["Hamburg", undefined],
    ]);
  });

  it("skips the geocoder for a too-short query", async () => {
    const geocoder: Geocoder = { geocode: vi.fn(), reverse: vi.fn() };
    expect(await geocodeQuery("ab", geocoder)).toEqual([]);
    expect(geocoder.geocode).not.toHaveBeenCalled();
  });

  it.each(["53.55108, 9.99368", "32U NE 65833 34035", "///filled.count.soap"])(
    "skips the geocoder for %j, a coordinate or What3Words",
    async (query) => {
      const geocoder: Geocoder = { geocode: vi.fn(), reverse: vi.fn() };
      expect(await geocodeQuery(query, geocoder)).toEqual([]);
      expect(await geocodeQueryForTokenLink(query, geocoder)).toEqual([]);
      expect(geocoder.geocode).not.toHaveBeenCalled();
    },
  );

  it("skips the geocoder when the rate gate is exhausted", async () => {
    const geocoder: Geocoder = {
      geocode: vi.fn(async () => [{ label: "Hamburg", lat: 53.55, lng: 9.99 }]),
      reverse: vi.fn(),
    };
    await geocodeQuery("Hamburg", geocoder); // first call acquires the gate
    expect(await geocodeQuery("Hamburg", geocoder)).toEqual([]); // gate blocks
    expect(geocoder.geocode).toHaveBeenCalledTimes(1);
  });

  it("degrades to no hits when the geocoder throws", async () => {
    const geocoder: Geocoder = {
      geocode: vi.fn(async () => {
        throw new Error("upstream down");
      }),
      reverse: vi.fn(),
    };
    expect(await geocodeQuery("Hamburg", geocoder)).toEqual([]);
  });

  it("finds nothing for a query over 200 characters, without asking the geocoder or using up the slot", async () => {
    const geocoder = hamburg();
    expect(await geocodeQuery("a".repeat(201), geocoder)).toEqual([]);
    expect(geocoder.geocode).not.toHaveBeenCalled();
    expect(await geocodeQuery("Hamburg", geocoder)).toHaveLength(1);
  });

  it("finds nothing for a query that is not text, without asking the geocoder or using up the slot", async () => {
    const geocoder = hamburg();
    // biome-ignore lint/suspicious/noExplicitAny: die Action nimmt, was der Client schickt
    expect(await geocodeQuery(12345 as any, geocoder)).toEqual([]);
    expect(geocoder.geocode).not.toHaveBeenCalled();
    expect(await geocodeQuery("Hamburg", geocoder)).toHaveLength(1);
  });

  it("ignores surrounding spaces and counts a character outside the BMP once", async () => {
    const geocoder = hamburg();
    expect(
      await geocodeQuery(`  ${"🚒".repeat(200)}  `, geocoder),
    ).toHaveLength(1);
  });
});

describe("geocodeQueryForTokenLink", () => {
  const T0 = Date.UTC(2026, 9, 3);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    geocodeGate.reset();
    tokenLinkGeocodeGate.reset();
  });

  afterEach(() => vi.useRealTimers());

  it("asks the geocoder at most once in 3 seconds", async () => {
    const geocoder = hamburg();
    expect(await geocodeQueryForTokenLink("Hamburg", geocoder)).toHaveLength(1);
    vi.setSystemTime(T0 + 2999);
    expect(await geocodeQueryForTokenLink("Hamburg", geocoder)).toEqual([]);
    vi.setSystemTime(T0 + 3000);
    expect(await geocodeQueryForTokenLink("Hamburg", geocoder)).toHaveLength(1);
  });

  it("leaves the shared slot to logged-in users when its own limit refuses", async () => {
    const geocoder = hamburg();
    await geocodeQueryForTokenLink("Hamburg", geocoder);
    vi.setSystemTime(T0 + 1500);

    expect(await geocodeQueryForTokenLink("Hamburg", geocoder)).toEqual([]);
    expect(await geocodeQuery("Hamburg", geocoder)).toHaveLength(1);
  });

  it("finds nothing when the shared limit is used up by a logged-in search", async () => {
    const geocoder = hamburg();
    await geocodeQuery("Hamburg", geocoder);

    expect(await geocodeQueryForTokenLink("Hamburg", geocoder)).toEqual([]);
    expect(geocoder.geocode).toHaveBeenCalledTimes(1);
  });

  it("leaves logged-in users at least two thirds while token links search all the time", async () => {
    const calledAt: number[] = [];
    const geocoder: Geocoder = {
      geocode: async () => {
        calledAt.push(Date.now());
        return [{ label: "Hamburg", lat: 53.55, lng: 9.99 }];
      },
      reverse: async () => null,
    };
    const tokenHitsAt: number[] = [];
    const loggedInHitsAt: number[] = [];

    for (let ms = 0; ms < 6000; ms += 500) {
      vi.setSystemTime(T0 + ms);
      if ((await geocodeQueryForTokenLink("Hamburg", geocoder)).length > 0)
        tokenHitsAt.push(ms);
      if (ms % 1000 !== 0) continue;
      if ((await geocodeQuery("Hamburg", geocoder)).length > 0)
        loggedInHitsAt.push(ms);
    }

    expect(gaps(calledAt).every((gap) => gap >= 1000)).toBe(true);
    expect(gaps(tokenHitsAt).every((gap) => gap >= 3000)).toBe(true);
    expect(loggedInHitsAt.length).toBeGreaterThanOrEqual(4);
  });

  it("uses up neither limit for a query over 200 characters or a too-short one", async () => {
    const geocoder = hamburg();
    expect(await geocodeQueryForTokenLink("a".repeat(201), geocoder)).toEqual(
      [],
    );
    expect(await geocodeQueryForTokenLink("ab", geocoder)).toEqual([]);
    expect(geocoder.geocode).not.toHaveBeenCalled();

    expect(await geocodeQueryForTokenLink("Hamburg", geocoder)).toHaveLength(1);
  });
});

function gaps(times: number[]): number[] {
  return times.slice(1).map((t, i) => t - times[i]);
}

describe("nearestAddress", () => {
  const PLAN = { label: "Plan, 20095 Hamburg", lat: 53.5511, lng: 9.9937 };
  const reverser = (answer: () => Promise<unknown>) => ({
    geocode: vi.fn(),
    reverse: vi.fn(answer),
  });
  beforeEach(() => geocodeGate.reset());

  it("gives the address the geocoder finds near the point", async () => {
    const geocoder = reverser(async () => PLAN);
    expect(
      await nearestAddress(
        { lat: 53.55108, lng: 9.99368 },
        geocoder as Geocoder,
      ),
    ).toEqual({ address: PLAN });
    expect(geocoder.reverse).toHaveBeenCalledWith({
      lat: 53.55108,
      lng: 9.99368,
    });
  });

  it("says when there is none within 100 m", async () => {
    expect(
      await nearestAddress(
        { lat: 53.5, lng: 9.9 },
        reverser(async () => null) as Geocoder,
      ),
    ).toEqual({ error: "Keine Adresse im Umkreis von 100 m." });
  });

  it.each<[unknown]>([[{ lat: 91, lng: 0 }], [{ lat: "53", lng: 9 }], [null]])(
    "asks nothing for %j",
    async (position) => {
      const geocoder = reverser(async () => PLAN);
      expect(await nearestAddress(position, geocoder as Geocoder)).toEqual({
        error: "Ungültige Koordinaten.",
      });
      expect(geocoder.reverse).not.toHaveBeenCalled();
    },
  );

  it("shares the address search's rate limit", async () => {
    const geocoder = reverser(async () => PLAN);
    geocodeGate.tryAcquire();
    expect(
      await nearestAddress({ lat: 53.5, lng: 9.9 }, geocoder as Geocoder),
    ).toEqual({
      error: "Adresssuche: zu viele Anfragen, bitte gleich noch einmal.",
    });
    expect(geocoder.reverse).not.toHaveBeenCalled();
  });

  it("degrades to a hint when the geocoder fails, and logs why", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(
      await nearestAddress(
        { lat: 53.5, lng: 9.9 },
        reverser(async () => {
          throw new Error("upstream down");
        }) as Geocoder,
      ),
    ).toEqual({ error: "Die Adresssuche ist gerade nicht erreichbar." });
    expect(warned).toHaveBeenCalledWith(
      "Rückwärtssuche gescheitert: upstream down",
    );
    warned.mockRestore();
  });
});
