import { afterEach, describe, expect, it, vi } from "vitest";
import { trackPendingTimers } from "./pending-timers";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("trackPendingTimers", () => {
  let cancel = () => {};

  afterEach(() => {
    cancel();
  });

  it("cancels a timer and an animation frame that are still scheduled", async () => {
    cancel = trackPendingTimers();
    const late = vi.fn();
    setTimeout(late, 20);
    requestAnimationFrame(late);

    cancel();
    await wait(60);

    expect(late).not.toHaveBeenCalled();
  });

  it("lets timers and animation frames run as usual, with their arguments", async () => {
    cancel = trackPendingTimers();
    const timer = vi.fn();
    const frame = vi.fn();
    setTimeout(timer, 0, "a", 1);
    requestAnimationFrame(frame);

    await wait(40);

    expect(timer).toHaveBeenCalledExactlyOnceWith("a", 1);
    expect(frame).toHaveBeenCalledExactlyOnceWith(expect.any(Number));
  });

  it("still clears a single timer or animation frame", async () => {
    cancel = trackPendingTimers();
    const cleared = vi.fn();
    clearTimeout(setTimeout(cleared, 0));
    cancelAnimationFrame(requestAnimationFrame(cleared));

    await wait(40);

    expect(cleared).not.toHaveBeenCalled();
  });

  it("puts the original functions back when it cancels", () => {
    const original = [
      setTimeout,
      clearTimeout,
      requestAnimationFrame,
      cancelAnimationFrame,
    ];

    cancel = trackPendingTimers();
    expect(setTimeout).not.toBe(original[0]);
    cancel();

    expect([
      setTimeout,
      clearTimeout,
      requestAnimationFrame,
      cancelAnimationFrame,
    ]).toEqual(original);
  });
});
