import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearOfflineQueue,
  enqueue,
  type QueuedEntry,
  queuedEntries,
} from "./offline-queue";
import { RETRY_MS, useOfflineSync } from "./useOfflineSync";

const queued = (
  id: string,
  journalId: string,
  author = "anna",
): QueuedEntry => ({
  journalId,
  target: { kind: "einsatz", id: `inc-${journalId}` },
  content: { text: id, sender: null, recipient: null, channel: null },
  device: { id, recordedAt: "2026-12-06T14:00:00.000Z", author },
});

const setOnline = (online: boolean) => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  window.dispatchEvent(new Event(online ? "online" : "offline"));
};

afterEach(() => {
  cleanup();
  clearOfflineQueue();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("useOfflineSync", () => {
  it("sends the waiting entries of every ETB to their targets once back online", async () => {
    act(() => setOnline(false));
    enqueue(queued("a", "op-1"));
    enqueue(queued("b", "op-2"));
    const send = vi.fn(
      async (_target: unknown, _content: unknown, _device: unknown) => ({}),
    );
    renderHook(() => useOfflineSync("anna", send));
    expect(send).not.toHaveBeenCalled();

    act(() => setOnline(true));

    await waitFor(() => expect(queuedEntries()).toEqual([]));
    expect(send.mock.calls.map(([target]) => target)).toEqual([
      { kind: "einsatz", id: "inc-op-1" },
      { kind: "einsatz", id: "inc-op-2" },
    ]);
  });

  it("retries while entries still wait", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    enqueue(queued("a", "op-1"));
    const send = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({});
    renderHook(() => useOfflineSync("anna", send));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RETRY_MS);
    });

    await waitFor(() => expect(queuedEntries()).toEqual([]));
  });

  it("leaves entries of another name alone, and sends nothing when disabled", async () => {
    enqueue(queued("a", "op-1", "bernd"));
    enqueue(queued("b", "op-1"));
    const send = vi.fn(
      async (_target: unknown, _content: unknown, _device: unknown) => ({}),
    );

    renderHook(() => useOfflineSync("anna", send, false));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(send).not.toHaveBeenCalled();

    renderHook(() => useOfflineSync("anna", send));
    await waitFor(() =>
      expect(queuedEntries().map((e) => e.device.id)).toEqual(["a"]),
    );
  });
});
