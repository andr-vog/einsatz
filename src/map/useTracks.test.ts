import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@/test/render";
import { TRACKS_REFRESH_MS, useTracks } from "./useTracks";

const TRACK = {
  mapSymbolId: "s1",
  traccarDeviceId: 7,
  label: "RK 83/1",
  points: [{ lat: 48.9, lng: 9.2, at: "2026-12-06T10:00:00.000Z" }],
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const answering = (body: unknown) =>
  vi.fn(async (_url: string) => ({ ok: true, json: async () => body }));

function render(fetcher: ReturnType<typeof answering>, shown = true) {
  return renderHook(
    ({ shown, change }) => useTracks("op-1", shown, change, fetcher),
    { initialProps: { shown, change: 0 } },
  );
}

describe("useTracks", () => {
  it("fetches nothing and shows nothing while switched off", async () => {
    const fetcher = answering([TRACK]);
    const { result } = render(fetcher, false);

    await act(() => vi.runAllTimersAsync());

    expect(fetcher).not.toHaveBeenCalled();
    expect(result.current).toEqual([]);
  });

  it("fetches the Spuren when switched on, with their times as dates", async () => {
    const fetcher = answering([TRACK]);
    const { result } = render(fetcher);

    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(fetcher).toHaveBeenCalledWith("/rahmeneinsaetze/op-1/spuren");
    expect(result.current).toEqual([
      {
        ...TRACK,
        points: [{ lat: 48.9, lng: 9.2, at: new Date("2026-12-06T10:00:00Z") }],
      },
    ]);
  });

  it("fetches again after a change, but at most every 30 seconds", async () => {
    const fetcher = answering([TRACK]);
    const { rerender } = render(fetcher);
    await act(() => vi.advanceTimersByTimeAsync(0));

    rerender({ shown: true, change: 1 });
    rerender({ shown: true, change: 2 });
    await act(() => vi.advanceTimersByTimeAsync(TRACKS_REFRESH_MS - 1));
    expect(fetcher).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("hides the Spuren when switched off, and fetches at once when on again", async () => {
    const fetcher = answering([TRACK]);
    const { result, rerender } = render(fetcher);
    await act(() => vi.advanceTimersByTimeAsync(0));

    rerender({ shown: false, change: 0 });
    expect(result.current).toEqual([]);

    rerender({ shown: true, change: 0 });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.current).toHaveLength(1);
  });

  it("fetches nothing more while nothing changes", async () => {
    const fetcher = answering([TRACK]);
    render(fetcher);
    await act(() => vi.advanceTimersByTimeAsync(3 * TRACKS_REFRESH_MS));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("keeps showing what it fetched while the change goes on", async () => {
    const fetcher = answering([TRACK]);
    const { result, rerender } = render(fetcher);
    rerender({ shown: true, change: 1 });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current).toHaveLength(1);
  });

  it("fetches with the browser's own fetch by default", async () => {
    const fetcher = vi.fn(function (this: unknown, _url: string) {
      if (this !== undefined && this !== globalThis) {
        throw new TypeError("Illegal invocation");
      }
      return Promise.resolve(Response.json([TRACK]));
    });
    vi.stubGlobal("fetch", fetcher);
    try {
      const { result } = renderHook(() => useTracks("op-1", true, 0));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(result.current).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps the last Spuren when fetching fails", async () => {
    const fetcher = answering([TRACK]);
    const { result, rerender } = render(fetcher);
    await act(() => vi.advanceTimersByTimeAsync(0));
    fetcher.mockRejectedValueOnce(new Error("offline"));

    rerender({ shown: true, change: 1 });
    await act(() => vi.advanceTimersByTimeAsync(TRACKS_REFRESH_MS));

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.current).toHaveLength(1);
  });
});
