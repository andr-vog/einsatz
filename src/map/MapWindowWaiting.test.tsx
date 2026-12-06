import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@/test/render";
import { fakeMapAdapterFactory } from "./adapter.fixtures";
import type { GeneralMapViewProps } from "./GeneralMapView";
import { MapWindowWaiting } from "./MapWindowWaiting";
import { openWindowLink } from "./window-link";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

afterEach(() => {
  replace.mockReset();
});

const map = (): GeneralMapViewProps => ({
  running: [{ id: "op-1", name: "Test", status: "active", kind: "single" }],
  organizationDefaultView: null,
  tileUrl: "/kacheln/{source}/{z}/{x}/{y}.png",
  geocoderAttribution: "Adresssuche © OpenStreetMap",
  hasAdminNotices: false,
  onGeocode: vi.fn(async () => []),
  locationServices: {
    what3words: null,
    nearestAddress: vi.fn(async () => ({ error: "nichts" })),
  },
  newIncident: { onCreate: vi.fn(), onLocate: vi.fn() },
  factory: fakeMapAdapterFactory().factory,
});

describe("MapWindowWaiting", () => {
  it("shows the Lagekarte while the main window shows no Rahmeneinsatz", () => {
    render(<MapWindowWaiting map={map()} />);

    expect(screen.getByRole("heading", { name: "Lagekarte" })).toBeVisible();
    expect(screen.getByText("Kartenfenster")).toBeVisible();
    expect(replace).not.toHaveBeenCalled();
  });

  it("leaves switching and creating Einsätze to the main window", () => {
    render(<MapWindowWaiting map={map()} />);

    expect(screen.queryByRole("button", { name: /Einsätze/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Übersicht" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Einsatz anlegen" }),
    ).toBeNull();
  });

  it("switches to the map of the Rahmeneinsatz the main window of this computer shows", async () => {
    render(<MapWindowWaiting map={map()} />);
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
