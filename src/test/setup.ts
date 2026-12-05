import "@testing-library/jest-dom/vitest";
import { notifications } from "@mantine/notifications";
import { cleanup } from "@testing-library/react";
import { afterAll, afterEach, vi } from "vitest";
import { trackPendingTimers } from "./pending-timers";

afterEach(() => {
  cleanup();
  notifications.clean();
  localStorage.clear();
});

// A timer or animation frame still scheduled when a test file ends would fire
// into the environment already torn down (see pending-timers.ts).
afterAll(trackPendingTimers());

// Mantine components rely on browser APIs jsdom does not implement.
if (typeof window !== "undefined") {
  window.matchMedia =
    window.matchMedia ||
    ((query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as unknown as MediaQueryList);

  window.scrollTo = window.scrollTo || vi.fn();

  Element.prototype.scrollIntoView =
    Element.prototype.scrollIntoView || (() => {});

  class IntersectionObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  window.IntersectionObserver =
    window.IntersectionObserver ||
    (IntersectionObserverStub as unknown as typeof IntersectionObserver);

  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  window.ResizeObserver =
    window.ResizeObserver ||
    (ResizeObserverStub as unknown as typeof ResizeObserver);
}

// Node's BroadcastChannel reaches across worker threads, i.e. across test
// files running in parallel: an open Lageansicht of one file would count as
// the Kartenfenster of another. This one only connects channels of this
// thread, like windows of one browser, and delivers asynchronously like the
// real one.
{
  const channels = new Map<string, Set<ThreadBroadcastChannel>>();
  class ThreadBroadcastChannel extends EventTarget {
    readonly name: string;
    onmessage: ((event: MessageEvent) => void) | null = null;
    private closed = false;
    constructor(name: string) {
      super();
      this.name = name;
      let peers = channels.get(name);
      if (!peers) {
        peers = new Set();
        channels.set(name, peers);
      }
      peers.add(this);
    }
    postMessage(data: unknown) {
      if (this.closed) throw new Error("BroadcastChannel is closed");
      const copy = structuredClone(data);
      for (const peer of channels.get(this.name) ?? []) {
        if (peer === this) continue;
        setTimeout(() => {
          if (peer.closed) return;
          const event = new MessageEvent("message", { data: copy });
          peer.onmessage?.(event);
          peer.dispatchEvent(event);
        }, 0);
      }
    }
    close() {
      this.closed = true;
      channels.get(this.name)?.delete(this);
    }
  }
  vi.stubGlobal("BroadcastChannel", ThreadBroadcastChannel);
  afterEach(() => {
    vi.stubGlobal("BroadcastChannel", ThreadBroadcastChannel);
  });
}
