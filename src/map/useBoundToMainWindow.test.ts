import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALONE_AFTER_MS, useBoundToMainWindow } from "./useBoundToMainWindow";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useBoundToMainWindow", () => {
  it("closes the map window when its main window goes away", () => {
    const close = vi.fn();
    const { rerender, result } = renderHook(
      ({ open }) => useBoundToMainWindow(open, close),
      { initialProps: { open: true } },
    );
    expect(close).not.toHaveBeenCalled();

    rerender({ open: false });

    expect(close).toHaveBeenCalledTimes(1);
    // Darf der Browser es nicht schließen, deckt es die Karte ab.
    expect(result.current.alone).toBe(true);
  });

  it("is alone after a while without ever seeing a main window, but does not close", () => {
    const close = vi.fn();
    const { result } = renderHook(() => useBoundToMainWindow(false, close));
    expect(result.current.alone).toBe(false);

    act(() => vi.advanceTimersByTime(ALONE_AFTER_MS));

    expect(result.current.alone).toBe(true);
    expect(close).not.toHaveBeenCalled();
  });

  it("is no longer alone once a main window comes back", () => {
    const close = vi.fn();
    const { rerender, result } = renderHook(
      ({ open }) => useBoundToMainWindow(open, close),
      { initialProps: { open: false } },
    );
    act(() => vi.advanceTimersByTime(ALONE_AFTER_MS));

    rerender({ open: true });

    expect(result.current.alone).toBe(false);
  });
});
