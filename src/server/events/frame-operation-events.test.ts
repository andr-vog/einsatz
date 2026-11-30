import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertAtMostTwoPerSecond,
  assertLastChangeArrivesWithinOneSecond,
} from "./coalescing.fixtures";
import {
  publishAllFrameOperationsChanged,
  publishFrameOperationChanged,
  subscribeFrameOperation,
} from "./frame-operation-events";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.runAllTimers(); // keine offenen Fenster in den nächsten Test mitnehmen
  vi.useRealTimers();
});

describe("frame operation events bus", () => {
  it("notifies subscribers of their own frame operation only", () => {
    const a = vi.fn();
    const b = vi.fn();
    subscribeFrameOperation("op-a", a);
    subscribeFrameOperation("op-b", b);

    publishFrameOperationChanged("op-a");
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
  });

  it("notifies every subscriber of the same frame operation", () => {
    const one = vi.fn();
    const two = vi.fn();
    subscribeFrameOperation("op-multi", one);
    subscribeFrameOperation("op-multi", two);

    publishFrameOperationChanged("op-multi");
    expect(one).toHaveBeenCalledTimes(1);
    expect(two).toHaveBeenCalledTimes(1);
  });

  it("isolates a throwing listener from the others and from the publisher", () => {
    const bad = vi.fn(() => {
      throw new Error("stream closed");
    });
    const good = vi.fn();
    subscribeFrameOperation("op-iso", bad);
    subscribeFrameOperation("op-iso", good);

    expect(() => publishFrameOperationChanged("op-iso")).not.toThrow();
    expect(good).toHaveBeenCalledTimes(1); // ein kaputter Abonnent bricht die Verteilung nicht ab
  });

  it("isolates a throwing listener also in a delayed notification", () => {
    const bad = vi.fn(() => {
      throw new Error("stream closed");
    });
    const good = vi.fn();
    subscribeFrameOperation("op-iso-late", bad);
    subscribeFrameOperation("op-iso-late", good);

    publishFrameOperationChanged("op-iso-late");
    publishFrameOperationChanged("op-iso-late");
    expect(() => vi.runAllTimers()).not.toThrow();
    expect(good).toHaveBeenCalledTimes(2);
  });

  it("stops notifying after unsubscribe", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeFrameOperation("op-x", listener);
    unsubscribe();
    publishFrameOperationChanged("op-x");
    expect(listener).not.toHaveBeenCalled();
  });

  it("does not deliver a delayed notification to a listener that unsubscribed", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeFrameOperation("op-gone", listener);
    publishFrameOperationChanged("op-gone");
    publishFrameOperationChanged("op-gone");
    unsubscribe();

    vi.runAllTimers();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("publishAllFrameOperationsChanged", () => {
  it("notifies every Rahmeneinsatz that has subscribers, once each", () => {
    const a = vi.fn();
    const b = vi.fn();
    const b2 = vi.fn();
    subscribeFrameOperation("op-all-a", a);
    subscribeFrameOperation("op-all-b", b);
    subscribeFrameOperation("op-all-b", b2);

    publishAllFrameOperationsChanged();

    expect([a, b, b2].map((l) => l.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it("coalesces with changes of the Rahmeneinsatz itself", () => {
    const a = vi.fn();
    subscribeFrameOperation("op-all-c", a);

    publishFrameOperationChanged("op-all-c");
    publishAllFrameOperationsChanged();
    expect(a).toHaveBeenCalledTimes(1);

    vi.runAllTimers();
    expect(a).toHaveBeenCalledTimes(2);
  });

  it("does nothing without subscribers", () => {
    expect(() => publishAllFrameOperationsChanged()).not.toThrow();
  });
});

describe("coalescing changes per Rahmeneinsatz", () => {
  it("notifies at once when an idle Rahmeneinsatz changes", () => {
    const listener = vi.fn();
    subscribeFrameOperation("op-idle", listener);

    publishFrameOperationChanged("op-idle");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("notifies at most twice per second for a burst of 50 changes over 2 s", () => {
    const publishTimes = Array.from({ length: 50 }, (_, i) => i * 40);
    const notified = notificationTimes("op-burst", publishTimes);

    assertAtMostTwoPerSecond(notified);
    assertLastChangeArrivesWithinOneSecond(notified, publishTimes);
  });

  it("notifies at most twice per second for changes on the window edges", () => {
    const edges = [500, 600].flatMap((step) =>
      Array.from({ length: 3000 / step }, (_, i) => (i + 1) * step),
    );
    const publishTimes = [
      ...new Set([0, ...edges.flatMap((t) => [t - 1, t])]),
    ].sort((a, b) => a - b);
    const notified = notificationTimes("op-edges", publishTimes);

    assertAtMostTwoPerSecond(notified);
    assertLastChangeArrivesWithinOneSecond(notified, publishTimes);
  });

  it("does not hold back one Rahmeneinsatz with a burst on another", () => {
    const a = vi.fn();
    const b = vi.fn();
    subscribeFrameOperation("op-burst-a", a);
    subscribeFrameOperation("op-burst-b", b);

    publishFrameOperationChanged("op-burst-a");
    publishFrameOperationChanged("op-burst-a");
    publishFrameOperationChanged("op-burst-b");

    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
  });
});

/**
 * Publishes at the given offsets (ms from now) and returns the offsets at which
 * a subscriber was notified, once every pending notification has gone out.
 */
function notificationTimes(
  frameOperationId: string,
  publishTimes: number[],
): number[] {
  const start = Date.now();
  const notified: number[] = [];
  subscribeFrameOperation(frameOperationId, () =>
    notified.push(Date.now() - start),
  );
  for (const t of publishTimes) {
    vi.advanceTimersByTime(start + t - Date.now());
    publishFrameOperationChanged(frameOperationId);
  }
  vi.runAllTimers();
  return notified;
}
