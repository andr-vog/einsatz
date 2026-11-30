import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@/test/render";
import { MapWindowWaiting } from "./MapWindowWaiting";
import { openWindowLink } from "./window-link";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

afterEach(() => {
  replace.mockReset();
});

describe("MapWindowWaiting", () => {
  it("waits for a Rahmeneinsatz in the main window", () => {
    render(<MapWindowWaiting />);
    expect(
      screen.getByText(/Wartet auf einen Rahmeneinsatz im Hauptfenster/),
    ).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("switches to the map of the Rahmeneinsatz the main window of this computer shows", async () => {
    render(<MapWindowWaiting />);
    let main: ReturnType<typeof openWindowLink> | undefined;
    act(() => {
      main = openWindowLink({
        role: "main",
        frameOperationId: "op-7",
        channel: new BroadcastChannel("einsatz:fenster"),
      });
    });

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/rahmeneinsaetze/op-7/karte"),
    );
    main?.close();
  });
});
