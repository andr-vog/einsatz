import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearOfflineQueue,
  dequeue,
  enqueue,
  QUEUE_STORAGE_FAILED,
  type QueuedEntry,
  queueAsText,
  queuedEntries,
  subscribeQueue,
  syncQueue,
} from "./offline-queue";

const queued = (
  id: string,
  journalId = "op-1",
  author = "anna",
): QueuedEntry => ({
  journalId,
  target: { kind: "rahmeneinsatz", id: journalId },
  content: {
    text: `Eintrag ${id}`,
    sender: null,
    recipient: null,
    channel: null,
  },
  device: { id, recordedAt: "2026-12-06T14:00:00.000Z", author },
});

const sent = (send: { mock: { calls: [QueuedEntry][] } }) =>
  send.mock.calls.map(([entry]) => entry.device.id);

afterEach(() => {
  vi.restoreAllMocks();
  clearOfflineQueue();
});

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

  it("refuses an entry it cannot store, and keeps the earlier ones", () => {
    enqueue(queued("a"));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("voll", "QuotaExceededError");
    });

    expect(() => enqueue(queued("b"))).toThrow(QUEUE_STORAGE_FAILED);

    expect(queuedEntries().map((e) => e.device.id)).toEqual(["a"]);
    vi.restoreAllMocks();
    expect(
      JSON.parse(localStorage.getItem("einsatz:etb-warteschlange") ?? "[]"),
    ).toHaveLength(1);
  });

  it("sends the entries of every ETB written under the signed-in name, in order, each with its target", async () => {
    enqueue(queued("a"));
    enqueue(queued("x", "op-2"));
    enqueue(queued("b"));
    const send = vi.fn(async (_entry: QueuedEntry) => ({}));

    expect(await syncQueue("anna", send)).toBe(3);

    expect(sent(send)).toEqual(["a", "x", "b"]);
    expect(send.mock.calls[1][0].target).toEqual({
      kind: "rahmeneinsatz",
      id: "op-2",
    });
    expect(queuedEntries()).toEqual([]);
  });

  it("keeps entries written under another name waiting until that name is signed in", async () => {
    enqueue(queued("a", "op-1", "bernd"));
    enqueue(queued("b"));
    const send = vi.fn(async (_entry: QueuedEntry) => ({}));

    expect(await syncQueue("anna", send)).toBe(1);
    expect(queuedEntries().map((e) => e.device.id)).toEqual(["a"]);

    expect(await syncQueue("bernd", send)).toBe(1);
    expect(sent(send)).toEqual(["b", "a"]);
    expect(queuedEntries()).toEqual([]);
  });

  it("sends an entry queued before targets were kept to the ETB it waits in", async () => {
    const { target: _, ...legacy } = queued("a", "op-7");
    enqueue(legacy);
    const send = vi.fn(async (_entry: QueuedEntry) => ({}));

    await syncQueue("anna", send);

    expect(send.mock.calls[0][0].target).toEqual({
      kind: "rahmeneinsatz",
      id: "op-7",
    });
  });

  it("stops while there is still no connection and keeps the rest", async () => {
    enqueue(queued("a"));
    enqueue(queued("b"));
    const send = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    expect(await syncQueue("anna", send)).toBe(0);

    expect(send).toHaveBeenCalledTimes(1);
    expect(queuedEntries().map((e) => e.device.id)).toEqual(["a", "b"]);
  });

  it("keeps a refused entry visible with the reason, sends the rest, and does not retry it", async () => {
    enqueue(queued("a"));
    enqueue(queued("b"));
    const send = vi.fn(async (entry: QueuedEntry) =>
      entry.device.id === "a"
        ? { error: "Der Rahmeneinsatz ist abgeschlossen." }
        : {},
    );

    await syncQueue("anna", send);
    await syncQueue("anna", send);

    expect(queuedEntries()).toEqual([
      { ...queued("a"), error: "Der Rahmeneinsatz ist abgeschlossen." },
    ]);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("keeps an arrived entry waiting if it cannot be removed, so it is sent again rather than lost", async () => {
    enqueue(queued("a"));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("gesperrt", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("gesperrt", "SecurityError");
    });

    await syncQueue("anna", async () => ({}));

    expect(queuedEntries().map((e) => e.device.id)).toEqual(["a"]);
  });

  it("writes all entries as text, for copying when nothing else helps", () => {
    enqueue({
      ...queued("a"),
      content: {
        text: "Pegel 4,20 m",
        sender: "UHSt 2",
        recipient: "EAL",
        channel: "Funk",
      },
    });
    enqueue(queued("b", "op-1", "bernd"));

    expect(queueAsText(queuedEntries())).toBe(
      [
        "06.12.26, 15:00 · anna · Von UHSt 2 an EAL (Funk)",
        "Pegel 4,20 m",
        "",
        "06.12.26, 15:00 · bernd",
        "Eintrag b",
      ].join("\n"),
    );
  });

  it("runs only one sync at a time", async () => {
    enqueue(queued("a"));
    let release = () => {};
    const send = vi.fn(
      () =>
        new Promise<object>((resolve) => {
          release = () => resolve({});
        }),
    );

    const first = syncQueue("anna", send);
    expect(await syncQueue("anna", send)).toBe(0);
    release();
    expect(await first).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
