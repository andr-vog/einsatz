import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STALE_PAGE_MS, useReloadStalePage } from "./useReloadStalePage";

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const setOnline = (online: boolean) => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  window.dispatchEvent(new Event(online ? "online" : "offline"));
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useReloadStalePage", () => {
  it("reloads once a page that is older than it can be when fresh (from the offline store)", () => {
    const reload = vi.fn();
    const stale = ago(STALE_PAGE_MS + 1000);
    const { rerender } = renderHook(() => useReloadStalePage(stale, reload));
    rerender();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("leaves a fresh page alone", () => {
    const reload = vi.fn();
    renderHook(() => useReloadStalePage(ago(1000), reload));

    expect(reload).not.toHaveBeenCalled();
  });

  it("waits for the network before reloading", () => {
    act(() => setOnline(false));
    const reload = vi.fn();
    const stale = ago(STALE_PAGE_MS + 1000);
    renderHook(() => useReloadStalePage(stale, reload));
    expect(reload).not.toHaveBeenCalled();

    act(() => setOnline(true));

    expect(reload).toHaveBeenCalledTimes(1);
  });
});
