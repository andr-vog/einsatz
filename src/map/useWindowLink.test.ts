import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWindowLink } from "./useWindowLink";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useWindowLink", () => {
  it("finds the other window of the same computer and passes orders between them", async () => {
    const onMessage = vi.fn();
    const map = renderHook(() =>
      useWindowLink({ role: "map", frameOperationId: "op-1", onMessage }),
    );
    const main = renderHook(() =>
      useWindowLink({ role: "main", frameOperationId: "op-1" }),
    );

    await waitFor(() =>
      expect(main.result.current.peer).toEqual({
        open: true,
        frameOperationId: "op-1",
      }),
    );
    await waitFor(() => expect(map.result.current.peer.open).toBe(true));

    act(() =>
      main.result.current.send({
        kind: "show",
        frameOperationId: "op-1",
        lat: 48.98,
        lng: 9.29,
      }),
    );
    await waitFor(() =>
      expect(onMessage).toHaveBeenCalledWith({
        kind: "show",
        frameOperationId: "op-1",
        lat: 48.98,
        lng: 9.29,
      }),
    );

    map.unmount();
    main.unmount();
  });

  it("knows no other window without BroadcastChannel and sends nothing", () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    const { result } = renderHook(() =>
      useWindowLink({ role: "main", frameOperationId: "op-1" }),
    );

    expect(result.current.peer).toEqual({
      open: false,
      frameOperationId: null,
    });
    expect(() =>
      result.current.send({
        kind: "open-incident",
        frameOperationId: "op-1",
        number: 1,
      }),
    ).not.toThrow();
  });
});
