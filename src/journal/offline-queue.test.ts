import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearOfflineQueue,
  dequeue,
  enqueue,
  type QueuedEntry,
  queuedEntries,
  subscribeQueue,
  syncQueue,
} from "./offline-queue";

const queued = (id: string, journalId = "op-1"): QueuedEntry => ({
  journalId,
  content: {
    text: `Eintrag ${id}`,
    sender: null,
    recipient: null,
    channel: null,
  },
  device: { id, recordedAt: "2026-12-06T14:00:00.000Z", author: "anna" },
});

afterEach(() => clearOfflineQueue());

describe("offline queue", () => {
  it("keeps waiting entries in order, also across a reload", () => {
    enqueue(queued("a"));
    enqueue(queued("b"));

    expect(queuedEntries().map((e) => e.device.id)).toEqual(["a", "b"]);
    expect(
      JSON.parse(localStorage.getItem("einsatz:etb-warteschlange") ?? "[]"),
    ).toHaveLength(2);
  });

  it("tells its listeners about every change", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeQueue(listener);

    enqueue(queued("a"));
    dequeue("a");
    unsubscribe();
    enqueue(queued("b"));

    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("sends the waiting entries of one ETB in order and drops what arrived", async () => {
    enqueue(queued("a"));
    enqueue(queued("x", "op-2"));
    enqueue(queued("b"));
    const send = vi.fn(
      async (_content: unknown, _device: { id: string }) => ({}),
    );

    expect(await syncQueue("op-1", send)).toBe(2);

    expect(send.mock.calls.map(([, device]) => device.id)).toEqual(["a", "b"]);
    expect(queuedEntries().map((e) => e.device.id)).toEqual(["x"]);
  });

  it("stops while there is still no connection and keeps the rest", async () => {
    enqueue(queued("a"));
    enqueue(queued("b"));
    const send = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    expect(await syncQueue("op-1", send)).toBe(0);

    expect(send).toHaveBeenCalledTimes(1);
    expect(queuedEntries().map((e) => e.device.id)).toEqual(["a", "b"]);
  });

  it("keeps a refused entry visible with the reason, sends the rest, and does not retry it", async () => {
    enqueue(queued("a"));
    enqueue(queued("b"));
    const send = vi.fn(async (_content: unknown, device: { id: string }) =>
      device.id === "a"
        ? { error: "Der Rahmeneinsatz ist abgeschlossen." }
        : {},
    );

    await syncQueue("op-1", send);
    await syncQueue("op-1", send);

    expect(queuedEntries()).toEqual([
      { ...queued("a"), error: "Der Rahmeneinsatz ist abgeschlossen." },
    ]);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("runs only one sync of an ETB at a time", async () => {
    enqueue(queued("a"));
    let release = () => {};
    const send = vi.fn(
      () =>
        new Promise<object>((resolve) => {
          release = () => resolve({});
        }),
    );

    const first = syncQueue("op-1", send);
    expect(await syncQueue("op-1", send)).toBe(0);
    release();
    expect(await first).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
