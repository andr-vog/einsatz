import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EntryContent } from "./entry-route";
import {
  clearOfflineQueue,
  type JournalTarget,
  QUEUE_STORAGE_FAILED,
  queuedEntries,
} from "./offline-queue";
import { SEND_TIMEOUT_MS, useOfflineJournal } from "./useOfflineJournal";

const FRAME: JournalTarget = { kind: "rahmeneinsatz", id: "op-1" };

const CONTENT: EntryContent = {
  text: "Deich hält",
  sender: "UHSt 2",
  recipient: "EAL",
  channel: "Funk",
};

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

describe("useOfflineJournal", () => {
  it("sends a new entry straight away when online, with a device key", async () => {
    const onAdd = vi.fn(async () => ({}));
    const { result } = renderHook(() =>
      useOfflineJournal("op-1", FRAME, "anna", onAdd),
    );

    expect(await act(() => result.current.add(CONTENT))).toEqual({});

    expect(onAdd).toHaveBeenCalledWith(CONTENT, {
      id: expect.any(String),
      recordedAt: null,
      author: "anna",
    });
    expect(queuedEntries()).toEqual([]);
  });

  it("passes on what the server refuses, without queueing it", async () => {
    const onAdd = vi.fn(async () => ({
      error: "Der Text darf nicht leer sein.",
    }));
    const { result } = renderHook(() =>
      useOfflineJournal("op-1", FRAME, "anna", onAdd),
    );

    expect(await act(() => result.current.add(CONTENT))).toEqual({
      error: "Der Text darf nicht leer sein.",
    });
    expect(queuedEntries()).toEqual([]);
  });

  it("queues an entry written offline with its target and the time it was recorded", async () => {
    const onAdd = vi.fn(async () => ({}));
    act(() => setOnline(false));
    const { result } = renderHook(() =>
      useOfflineJournal("op-1", FRAME, "anna", onAdd),
    );

    let added: unknown;
    await act(async () => {
      added = await result.current.add(CONTENT);
    });

    expect(added).toEqual({ queued: true });
    expect(onAdd).not.toHaveBeenCalled();
    expect(result.current.waiting).toEqual([
      {
        journalId: "op-1",
        target: FRAME,
        content: CONTENT,
        device: {
          id: expect.any(String),
          recordedAt: expect.any(String),
          author: "anna",
        },
      },
    ]);
  });

  it("keeps the target an entry was written for, also in another ETB view", async () => {
    act(() => setOnline(false));
    const incident: JournalTarget = { kind: "einsatz", id: "inc-1" };
    const { result } = renderHook(() =>
      useOfflineJournal("op-1", incident, "anna", vi.fn()),
    );

    await act(() => result.current.add(CONTENT));

    expect(queuedEntries()[0]).toMatchObject({
      journalId: "op-1",
      target: incident,
    });
  });

  it("says so when an entry can neither be sent nor stored on the device", async () => {
    act(() => setOnline(false));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("voll", "QuotaExceededError");
    });
    const { result } = renderHook(() =>
      useOfflineJournal("op-1", FRAME, "anna", vi.fn()),
    );

    expect(await act(() => result.current.add(CONTENT))).toEqual({
      error: QUEUE_STORAGE_FAILED,
    });
    expect(result.current.waiting).toEqual([]);
  });

  it("queues an entry whose sending fails", async () => {
    const onAdd = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { result } = renderHook(() =>
      useOfflineJournal("op-1", FRAME, "anna", onAdd),
    );

    expect(await act(() => result.current.add(CONTENT))).toEqual({
      queued: true,
    });
    expect(result.current.waiting).toHaveLength(1);
  });

  it("queues an entry the server does not answer in time (network without internet), recorded when it was sent", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-19T17:59:55Z"));
    const onAdd = vi.fn(() => new Promise<object>(() => {}));
    const { result } = renderHook(() =>
      useOfflineJournal("op-1", FRAME, "anna", onAdd),
    );

    let added: Promise<unknown> = Promise.resolve();
    act(() => {
      added = result.current.add(CONTENT);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS);
    });

    expect(await added).toEqual({ queued: true });
    expect(queuedEntries()).toHaveLength(1);
    // Abgeschickt um 17:59:55, nicht erst nach dem Warten: Ein Abschluss um
    // 18:00 macht ihn so zum Nachtrag, nicht zu einem Eintrag danach.
    expect(queuedEntries()[0].device.recordedAt).toBe(
      "2026-12-19T17:59:55.000Z",
    );
  });

  it("shows only the entries of its own ETB and discards one on request", async () => {
    act(() => setOnline(false));
    const onAdd = vi.fn(async () => ({}));
    const one = renderHook(() =>
      useOfflineJournal("op-1", FRAME, "anna", onAdd),
    );
    const other = renderHook(() =>
      useOfflineJournal(
        "op-2",
        { kind: "rahmeneinsatz", id: "op-2" },
        "anna",
        onAdd,
      ),
    );

    await act(async () => {
      await one.result.current.add(CONTENT);
    });

    expect(other.result.current.waiting).toEqual([]);
    act(() =>
      one.result.current.discard(one.result.current.waiting[0].device.id),
    );
    expect(one.result.current.waiting).toEqual([]);
  });

  it("has no queue without a signed-in author", async () => {
    act(() => setOnline(false));
    const onAdd = vi.fn(async () => ({}));
    const { result } = renderHook(() =>
      useOfflineJournal("op-1", FRAME, undefined, onAdd),
    );

    await act(() => result.current.add(CONTENT));

    expect(onAdd).toHaveBeenCalledWith(CONTENT);
    expect(queuedEntries()).toEqual([]);
  });
});
