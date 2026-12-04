import { describe, expect, it, vi } from "vitest";
import {
  endLiveConnections,
  onLiveConnectionsEnded,
  openLiveConnection,
} from "./live-connections";

describe("openLiveConnection", () => {
  it("lets connections in up to the limit and refuses the next", () => {
    expect(openLiveConnection("t:limit", 2)).not.toBeNull();
    expect(openLiveConnection("t:limit", 2)).not.toBeNull();
    expect(openLiveConnection("t:limit", 2)).toBeNull();
  });

  it("lets the next one in once a connection is released", () => {
    const release = openLiveConnection("t:release", 1);
    release?.();
    expect(openLiveConnection("t:release", 1)).not.toBeNull();
  });

  it("frees only one place when a connection is released twice", () => {
    const first = openLiveConnection("t:twice", 2);
    openLiveConnection("t:twice", 2);
    first?.();
    first?.();
    expect(openLiveConnection("t:twice", 2)).not.toBeNull();
    expect(openLiveConnection("t:twice", 2)).toBeNull();
  });

  it("counts each key on its own", () => {
    openLiveConnection("t:a", 1);
    expect(openLiveConnection("t:b", 1)).not.toBeNull();
  });
});

describe("endLiveConnections", () => {
  it("ends every connection registered under the key, and only those", () => {
    const ended: string[] = [];
    onLiveConnectionsEnded("t:end", () => ended.push("a"));
    onLiveConnectionsEnded("t:end", () => ended.push("b"));
    onLiveConnectionsEnded("t:other", () => ended.push("c"));

    endLiveConnections("t:end");

    expect(ended).toEqual(["a", "b"]);
  });

  it("no longer ends a connection that has unregistered", () => {
    const end = vi.fn();
    const unregister = onLiveConnectionsEnded("t:gone", end);
    unregister();
    endLiveConnections("t:gone");
    expect(end).not.toHaveBeenCalled();
  });

  it("ends the others when one of them fails", () => {
    const end = vi.fn();
    onLiveConnectionsEnded("t:fail", () => {
      throw new Error("kaputt");
    });
    onLiveConnectionsEnded("t:fail", end);
    endLiveConnections("t:fail");
    expect(end).toHaveBeenCalledTimes(1);
  });
});
