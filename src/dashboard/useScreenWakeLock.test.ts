import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useScreenWakeLock } from "./useScreenWakeLock";

function fakeWakeLock() {
  const release = vi.fn(async () => {});
  const request = vi.fn(async () => ({ release }));
  return { request, release };
}

describe("useScreenWakeLock", () => {
  it("keeps the screen on while mounted and lets go when unmounted", async () => {
    const lock = fakeWakeLock();
    const { unmount } = renderHook(() => useScreenWakeLock(lock));
    expect(lock.request).toHaveBeenCalledWith("screen");
    await waitFor(() => expect(lock.request).toHaveBeenCalledTimes(1));

    await Promise.resolve();
    unmount();
    await waitFor(() => expect(lock.release).toHaveBeenCalled());
  });

  it("asks again when the page becomes visible again", () => {
    const lock = fakeWakeLock();
    renderHook(() => useScreenWakeLock(lock));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(lock.request).toHaveBeenCalledTimes(2);
  });

  it("does nothing without support or when the browser refuses", async () => {
    expect(() => renderHook(() => useScreenWakeLock(undefined))).not.toThrow();
    const refusing = {
      request: vi.fn(async () => Promise.reject(new Error("nein"))),
    };
    renderHook(() => useScreenWakeLock(refusing));
    await waitFor(() => expect(refusing.request).toHaveBeenCalled());
  });
});
