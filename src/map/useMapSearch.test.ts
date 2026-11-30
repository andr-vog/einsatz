import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@/test/render";
import type { What3WordsResult } from "./location-services";
import type { SearchableSymbol } from "./search";
import { useMapSearch } from "./useMapSearch";

afterEach(cleanup);

const symbols: SearchableSymbol[] = [
  { id: "s1", composition: { text: "Rotkreuz 83/1" }, lat: 53.5, lng: 9.9 },
  { id: "s2", composition: { text: null }, lat: 1, lng: 2 },
];

describe("useMapSearch", () => {
  it("finds objects by Bezeichnung locally without geocoding", () => {
    const geocode = vi.fn(async () => []);
    const { result } = renderHook(() =>
      useMapSearch(symbols, geocode, vi.fn()),
    );
    act(() => result.current.setQuery("rotkreuz"));
    expect(result.current.objectResults.map((o) => o.id)).toEqual(["s1"]);
    expect(geocode).not.toHaveBeenCalled();
  });

  it("does not geocode a too-short query and keeps address results empty", () => {
    const geocode = vi.fn(async () => []);
    const { result } = renderHook(() =>
      useMapSearch(symbols, geocode, vi.fn()),
    );
    act(() => result.current.setQuery("ab"));
    expect(geocode).not.toHaveBeenCalled();
    expect(result.current.addressResults).toEqual([]);
  });

  it("geocodes the address query after a debounce and exposes the hits", async () => {
    vi.useFakeTimers();
    try {
      const geocode = vi.fn(async () => [
        { label: "Hamburg", lat: 53.55, lng: 9.99 },
      ]);
      const { result } = renderHook(() =>
        useMapSearch(symbols, geocode, vi.fn()),
      );
      act(() => result.current.setQuery("Hamburg"));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(299);
      });
      expect(geocode).not.toHaveBeenCalled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(geocode).toHaveBeenCalledWith("Hamburg");
      expect(result.current.addressResults).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears the hits of the previous query when the next search fails", async () => {
    vi.useFakeTimers();
    try {
      const geocode = vi
        .fn()
        .mockResolvedValueOnce([{ label: "Hauptstr", lat: 1, lng: 2 }])
        .mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const { result } = renderHook(() =>
        useMapSearch(symbols, geocode, vi.fn()),
      );
      act(() => result.current.setQuery("Hauptstr"));
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(result.current.addressResults).toHaveLength(1);

      act(() => result.current.setQuery("Bahnhofstr"));
      await act(() => vi.advanceTimersByTimeAsync(300));

      expect(result.current.addressResults).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lists an address the geocoder returns twice only once", async () => {
    vi.useFakeTimers();
    try {
      const rathaus = { label: "Rathaus, Hamburg", lat: 53.55, lng: 9.99 };
      const hafen = { label: "Hafen, Hamburg", lat: 53.54, lng: 9.97 };
      const geocode = vi.fn(async () => [rathaus, rathaus, hafen]);
      const { result } = renderHook(() =>
        useMapSearch(symbols, geocode, vi.fn()),
      );
      act(() => result.current.setQuery("Hamburg"));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(result.current.addressResults).toEqual([rathaus, hafen]);
    } finally {
      vi.useRealTimers();
    }
  });

  describe("Koordinaten", () => {
    it("offers a typed coordinate as a result without asking the geocoder", async () => {
      vi.useFakeTimers();
      try {
        const geocode = vi.fn(async () => []);
        const { result } = renderHook(() =>
          useMapSearch(symbols, geocode, vi.fn()),
        );
        act(() => result.current.setQuery("53° 33,065′ N, 9° 59,621′ O"));
        await act(() => vi.advanceTimersByTimeAsync(1000));
        expect(geocode).not.toHaveBeenCalled();
        expect(result.current.addressResults).toEqual([]);
        expect(result.current.coordinateResult?.label).toBe(
          "53.55108, 9.99368",
        );
        expect(result.current.coordinateResult?.lat).toBeCloseTo(53.55108, 5);
        expect(result.current.coordinateResult?.lng).toBeCloseTo(9.99368, 5);
      } finally {
        vi.useRealTimers();
      }
    });

    it("offers an MGRS reference the same way", () => {
      const geocode = vi.fn(async () => []);
      const { result } = renderHook(() =>
        useMapSearch(symbols, geocode, vi.fn()),
      );
      act(() => result.current.setQuery("32U NE 65833 34035"));
      // The middle of the square of a metre the reference names.
      expect(result.current.coordinateResult?.label).toBe("53.55108, 9.99369");
    });

    it("offers none for an address", () => {
      const geocode = vi.fn(async () => []);
      const { result } = renderHook(() =>
        useMapSearch(symbols, geocode, vi.fn()),
      );
      act(() => result.current.setQuery("Hamburg"));
      expect(result.current.coordinateResult).toBeNull();
      expect(result.current.what3words).toBeNull();
    });

    it("drops the address results of the previous query", async () => {
      vi.useFakeTimers();
      try {
        const geocode = vi.fn(async () => [
          { label: "Hamburg", lat: 53.55, lng: 9.99 },
        ]);
        const { result } = renderHook(() =>
          useMapSearch(symbols, geocode, vi.fn()),
        );
        act(() => result.current.setQuery("Hamburg"));
        await act(() => vi.advanceTimersByTimeAsync(300));
        act(() => result.current.setQuery("53.55108, 9.99368"));
        expect(result.current.addressResults).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("marks the chosen coordinate as Suchtreffer, and the map jumps there", () => {
      const geocode = vi.fn(async () => []);
      const jumpTo = vi.fn();
      const { result } = renderHook(() =>
        useMapSearch(symbols, geocode, jumpTo),
      );
      act(() => result.current.setQuery("-33.8568, 151.2153"));
      act(() => result.current.chooseAddress(result.current.coordinateResult!));
      expect(result.current.searchHit).toEqual({
        lat: -33.8568,
        lng: 151.2153,
      });
      expect(jumpTo).toHaveBeenCalledWith(-33.8568, 151.2153);
    });
  });

  describe("What3Words", () => {
    const SQUARE = {
      words: "gefüllt.kleiner.nachmittag",
      nearestPlace: "Hamburg",
      lat: 53.55108,
      lng: 9.993684,
    };
    const W3W = "///gefüllt.kleiner.nachmittag";

    function renderWith(
      resolve:
        | ((words: string) => Promise<What3WordsResult>)
        | null
        | undefined,
      geocode = vi.fn(async () => []),
    ) {
      const jumpTo = vi.fn();
      const hook = renderHook(() =>
        useMapSearch(symbols, geocode, jumpTo, resolve),
      );
      return { ...hook, jumpTo, geocode };
    }

    it("recognises three words but asks no service before the button", async () => {
      vi.useFakeTimers();
      try {
        const resolve = vi.fn(async () => SQUARE);
        const { result, geocode } = renderWith(resolve);
        act(() => result.current.setQuery(W3W));
        await act(() => vi.advanceTimersByTimeAsync(1000));
        expect(result.current.what3words).toMatchObject({
          unavailable: null,
          busy: false,
          hit: null,
          hint: null,
        });
        expect(resolve).not.toHaveBeenCalled();
        expect(geocode).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("resolves the words on request into a Suchtreffer „What3Words“", async () => {
      const resolve = vi.fn(async () => SQUARE);
      const { result, jumpTo } = renderWith(resolve);
      act(() => result.current.setQuery(W3W));

      await act(() => result.current.what3words!.resolve());

      expect(resolve).toHaveBeenCalledWith(W3W);
      const hit = result.current.what3words!.hit!;
      expect(hit).toEqual({
        label: "///gefüllt.kleiner.nachmittag (nahe Hamburg)",
        lat: 53.55108,
        lng: 9.993684,
      });
      act(() => result.current.chooseAddress(hit));
      expect(result.current.searchHit).toEqual({
        lat: 53.55108,
        lng: 9.993684,
      });
      expect(jumpTo).toHaveBeenCalledWith(53.55108, 9.993684);
    });

    it("shows the hint of a failed request", async () => {
      const { result } = renderWith(async () => ({
        error: "Diese drei Wörter kennt What3Words nicht.",
      }));
      act(() => result.current.setQuery(W3W));
      await act(() => result.current.what3words!.resolve());
      expect(result.current.what3words).toMatchObject({
        hit: null,
        hint: "Diese drei Wörter kennt What3Words nicht.",
      });
    });

    it("forgets the hit when the query changes", async () => {
      const { result } = renderWith(async () => SQUARE);
      act(() => result.current.setQuery(W3W));
      await act(() => result.current.what3words!.resolve());
      act(() => result.current.setQuery("///index.home.raft"));
      expect(result.current.what3words?.hit).toBeNull();
    });

    it("shows a hint when the request itself fails", async () => {
      const { result } = renderWith(async () => {
        throw new TypeError("Failed to fetch");
      });
      act(() => result.current.setQuery(W3W));
      await act(() => result.current.what3words!.resolve());
      expect(result.current.what3words).toMatchObject({
        busy: false,
        hint: "Keine Verbindung zum Server, bitte noch einmal.",
      });
    });

    it("is busy only for the words being resolved", async () => {
      let answer: (r: What3WordsResult) => void = () => {};
      const { result } = renderWith(
        () => new Promise<What3WordsResult>((r) => (answer = r)),
      );
      act(() => result.current.setQuery(W3W));
      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = result.current.what3words!.resolve();
      });
      expect(result.current.what3words?.busy).toBe(true);
      act(() => result.current.setQuery("///index.home.raft"));
      expect(result.current.what3words?.busy).toBe(false);
      await act(async () => {
        answer(SQUARE);
        await pending;
      });
    });

    it("forgets the answer when the same words are typed again", async () => {
      const { result } = renderWith(async () => ({
        error: "What3Words ist gerade nicht erreichbar.",
      }));
      act(() => result.current.setQuery(W3W));
      await act(() => result.current.what3words!.resolve());
      act(() => result.current.setQuery(""));
      act(() => result.current.setQuery(W3W));
      expect(result.current.what3words?.hint).toBeNull();
    });

    it("drops an answer that comes after the query changed", async () => {
      let answer: (r: What3WordsResult) => void = () => {};
      const { result } = renderWith(
        () => new Promise<What3WordsResult>((r) => (answer = r)),
      );
      act(() => result.current.setQuery(W3W));
      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = result.current.what3words!.resolve();
      });
      act(() => result.current.setQuery("///index.home.raft"));
      await act(async () => {
        answer(SQUARE);
        await pending;
      });
      expect(result.current.what3words?.hit).toBeNull();
    });

    it("says that What3Words is not set up, asking nothing", async () => {
      const { result } = renderWith(null);
      act(() => result.current.setQuery(W3W));
      expect(result.current.what3words?.unavailable).toBe(
        "What3Words ist nicht eingerichtet.",
      );
    });

    it("says that an Ansichtslink cannot resolve What3Words", () => {
      const { result } = renderWith(undefined);
      act(() => result.current.setQuery(W3W));
      expect(result.current.what3words?.unavailable).toBe(
        "What3Words gibt es im Ansichtslink nicht.",
      );
    });

    it("geocodes three words without /// and offers What3Words besides", async () => {
      vi.useFakeTimers();
      try {
        const { result, geocode } = renderWith(vi.fn());
        act(() => result.current.setQuery("Joh.Seb.Bach"));
        await act(() => vi.advanceTimersByTimeAsync(300));
        expect(geocode).toHaveBeenCalledWith("Joh.Seb.Bach");
        expect(result.current.what3words).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("Suchtreffer", () => {
    const RATHAUS = { label: "Rathaus, Hamburg", lat: 53.55, lng: 9.99 };
    const HAFEN = { label: "Hafen, Hamburg", lat: 53.54, lng: 9.97 };

    function renderSearch() {
      const geocode = async () => [];
      const jumpTo = vi.fn();
      const { result } = renderHook(() =>
        useMapSearch(symbols, geocode, jumpTo),
      );
      return { result, jumpTo };
    }

    it("has none before an address is chosen", () => {
      const { result } = renderSearch();
      expect(result.current.searchHit).toBeNull();
    });

    it("becomes the chosen address, and the map jumps there", () => {
      const { result, jumpTo } = renderSearch();
      act(() => result.current.setQuery("Hamburg"));
      act(() => result.current.chooseAddress(RATHAUS));
      expect(result.current.searchHit).toEqual({ lat: 53.55, lng: 9.99 });
      expect(jumpTo).toHaveBeenCalledWith(53.55, 9.99);
    });

    it("moves to another chosen address", () => {
      const { result } = renderSearch();
      act(() => result.current.chooseAddress(RATHAUS));
      act(() => result.current.chooseAddress(HAFEN));
      expect(result.current.searchHit).toEqual({ lat: 53.54, lng: 9.97 });
    });

    it("is gone once an Einsatzobjekt is chosen, and the map jumps there", () => {
      const { result, jumpTo } = renderSearch();
      act(() => result.current.chooseAddress(RATHAUS));
      act(() =>
        result.current.chooseObject({ id: "s1", label: "RK", lat: 1, lng: 2 }),
      );
      expect(result.current.searchHit).toBeNull();
      expect(jumpTo).toHaveBeenLastCalledWith(1, 2);
    });

    it.each([[""], ["   "]])("is gone once the query is emptied to %j", (q) => {
      const { result } = renderSearch();
      act(() => result.current.setQuery("Hamburg"));
      act(() => result.current.chooseAddress(RATHAUS));
      act(() => result.current.setQuery(q));
      expect(result.current.searchHit).toBeNull();
    });

    it("stays while the query changes without being emptied", () => {
      const { result } = renderSearch();
      act(() => result.current.setQuery("Hamburg"));
      act(() => result.current.chooseAddress(RATHAUS));
      act(() => result.current.setQuery("H"));
      expect(result.current.searchHit).toEqual({ lat: 53.55, lng: 9.99 });
    });
  });
});
