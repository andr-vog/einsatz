import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@/test/render";
import { useFrameOperationEvents } from "./useFrameOperationEvents";

class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];
  readyState = FakeEventSource.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: (() => void) | null = null;
  onerror: (() => void) | null = null;
  close = vi.fn();
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
}

const latest = () => FakeEventSource.instances.at(-1) as FakeEventSource;

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Der Server lehnt ab (403, 429, Umleitung): EventSource gibt auf. */
function refuse(source: FakeEventSource) {
  source.readyState = FakeEventSource.CLOSED;
  source.onerror?.();
}

describe("useFrameOperationEvents", () => {
  it("opens an EventSource for the url and says it is still connecting until it opens", () => {
    const { result } = renderHook(() => useFrameOperationEvents("/e", vi.fn()));
    expect(latest().url).toBe("/e");
    expect(result.current).toEqual({ connected: true, connecting: true });
    act(() => latest().onopen?.());
    expect(result.current).toEqual({ connected: true, connecting: false });
  });

  it("is no longer connecting once the first attempt fails", () => {
    const { result } = renderHook(() => useFrameOperationEvents("/e", vi.fn()));
    act(() => latest().onerror?.());
    expect(result.current).toEqual({ connected: false, connecting: false });
  });

  it("reloads once on the first connect: a change while connecting is not lost", () => {
    const onChanged = vi.fn();
    renderHook(() => useFrameOperationEvents("/e", onChanged));
    act(() => latest().onopen?.());
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("reloads on each message", () => {
    const onChanged = vi.fn();
    renderHook(() => useFrameOperationEvents("/e", onChanged));
    act(() => latest().onmessage?.());
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("marks disconnected on error and reloads once after a reconnect", () => {
    const onChanged = vi.fn();
    const { result } = renderHook(() =>
      useFrameOperationEvents("/e", onChanged),
    );
    act(() => latest().onopen?.()); // first connect: one reload
    act(() => latest().onerror?.()); // gap
    expect(result.current.connected).toBe(false);
    act(() => latest().onopen?.()); // reconnect: reload the full state
    expect(result.current.connected).toBe(true);
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it("closes the source on unmount", () => {
    const { unmount } = renderHook(() =>
      useFrameOperationEvents("/e", vi.fn()),
    );
    const source = latest();
    unmount();
    expect(source.close).toHaveBeenCalled();
  });

  it("keeps trying every 5 seconds after the server refused the connection", () => {
    vi.useFakeTimers();
    const onChanged = vi.fn();
    const { result } = renderHook(() =>
      useFrameOperationEvents("/e", onChanged),
    );
    const refused = latest();
    act(() => refuse(refused));
    expect(result.current.connected).toBe(false);
    expect(refused.close).toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(4_999));
    expect(FakeEventSource.instances).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1));
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(latest().url).toBe("/e");

    act(() => refuse(latest()));
    act(() => vi.advanceTimersByTime(5_000));
    expect(FakeEventSource.instances).toHaveLength(3);

    act(() => latest().onopen?.());
    expect(result.current.connected).toBe(true);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("leaves reconnecting to EventSource while it is still trying", () => {
    vi.useFakeTimers();
    renderHook(() => useFrameOperationEvents("/e", vi.fn()));
    act(() => latest().onerror?.()); // readyState CONNECTING
    act(() => vi.advanceTimersByTime(5_000));
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it("stops trying once unmounted", () => {
    vi.useFakeTimers();
    const { unmount } = renderHook(() =>
      useFrameOperationEvents("/e", vi.fn()),
    );
    act(() => refuse(latest()));
    unmount();
    vi.advanceTimersByTime(5_000);
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});
