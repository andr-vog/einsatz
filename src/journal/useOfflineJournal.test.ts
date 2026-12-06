import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EntryContent } from "./entry-route";
import { clearOfflineQueue, queuedEntries } from "./offline-queue";
import {
  RETRY_MS,
  SEND_TIMEOUT_MS,
  useOfflineJournal,
} from "./useOfflineJournal";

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
      useOfflineJournal("op-1", "anna", onAdd),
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
      useOfflineJournal("op-1", "anna", onAdd),
    );

    expect(await act(() => result.current.add(CONTENT))).toEqual({
      error: "Der Text darf nicht leer sein.",
    });
    expect(queuedEntries()).toEqual([]);
  });

  it("queues an entry written offline with the time it was recorded, and sends it once back online", async () => {
    const onAdd = vi.fn(async () => ({}));
    act(() => setOnline(false));
    const { result } = renderHook(() =>
      useOfflineJournal("op-1", "anna", onAdd),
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
        content: CONTENT,
        device: {
          id: expect.any(String),
          recordedAt: expect.any(String),
          author: "anna",
        },
      },
    ]);
    const { device } = result.current.waiting[0];

    act(() => setOnline(true));

    await waitFor(() => expect(result.current.waiting).toEqual([]));
    expect(onAdd).toHaveBeenCalledWith(CONTENT, device);
  });

  it("queues an entry whose sending fails, and retries it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onAdd = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({});
    const { result } = renderHook(() =>
      useOfflineJournal("op-1", "anna", onAdd),
    );

    let added: unknown;
    await act(async () => {
      added = await result.current.add(CONTENT);
    });
    expect(added).toEqual({ queued: true });
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(2));
    expect(result.current.waiting).toHaveLength(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RETRY_MS);
    });

    await waitFor(() => expect(result.current.waiting).toEqual([]));
    expect(onAdd).toHaveBeenCalledTimes(3);
  });

  it("queues an entry the server does not answer in time (network without internet)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onAdd = vi.fn(() => new Promise<object>(() => {}));
    const { result } = renderHook(() =>
      useOfflineJournal("op-1", "anna", onAdd),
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
  });

  it("shows only the entries of its own ETB and discards one on request", async () => {
    act(() => setOnline(false));
    const onAdd = vi.fn(async () => ({}));
    const one = renderHook(() => useOfflineJournal("op-1", "anna", onAdd));
    const other = renderHook(() => useOfflineJournal("op-2", "anna", onAdd));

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
      useOfflineJournal("op-1", undefined, onAdd),
    );

    await act(() => result.current.add(CONTENT));

    expect(onAdd).toHaveBeenCalledWith(CONTENT);
    expect(queuedEntries()).toEqual([]);
  });
});
