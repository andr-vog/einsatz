import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useLeaveGuard } from "./useLeaveGuard";

const leave = () => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("useLeaveGuard", () => {
  it("makes the browser ask before closing or reloading the window", () => {
    const { unmount } = renderHook(() => useLeaveGuard(true));
    expect(leave()).toBe(true);
    unmount();
    expect(leave()).toBe(false);
  });

  it("lets the window go when not enabled", () => {
    renderHook(() => useLeaveGuard(false));
    expect(leave()).toBe(false);
  });
});
