import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useMapLock } from "./useMapLock";

describe("useMapLock", () => {
  it("starts open, locks and unlocks", () => {
    const { result } = renderHook(() => useMapLock("map", "op-1"));
    expect(result.current.locked).toBe(false);

    act(() => result.current.toggle());
    expect(result.current.locked).toBe(true);

    act(() => result.current.toggle());
    expect(result.current.locked).toBe(false);
  });

  it("survives a reload of the same window, but is its own per window and Rahmeneinsatz", () => {
    const first = renderHook(() => useMapLock("map", "op-1"));
    act(() => first.result.current.toggle());
    first.unmount();

    expect(
      renderHook(() => useMapLock("map", "op-1")).result.current.locked,
    ).toBe(true);
    expect(
      renderHook(() => useMapLock("main", "op-1")).result.current.locked,
    ).toBe(false);
    expect(
      renderHook(() => useMapLock("map", "op-2")).result.current.locked,
    ).toBe(false);
  });

  it("still locks without storage, until the next reload", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceeded");
    });
    const { result } = renderHook(() => useMapLock("map", "op-1"));

    act(() => result.current.toggle());

    expect(result.current.locked).toBe(true);
    vi.restoreAllMocks();
  });
});
