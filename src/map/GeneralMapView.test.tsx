import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@/test/render";
import { fakeMapAdapterFactory } from "./adapter.fixtures";
import {
  GENERAL_MAP_KEY,
  GeneralMapView,
  type GeneralMapViewProps,
} from "./GeneralMapView";
import { FALLBACK_VIEW } from "./view";

function renderView(over: Partial<GeneralMapViewProps> = {}) {
  const fake = fakeMapAdapterFactory();
  const props: GeneralMapViewProps = {
    running: [],
    organizationDefaultView: null,
    tileUrl: "/kacheln/{source}/{z}/{x}/{y}.png",
    geocoderAttribution: "Adresssuche © OpenStreetMap",
    hasAdminNotices: false,
    onGeocode: vi.fn(async () => []),
    locationServices: {
      what3words: null,
      nearestAddress: vi.fn(async () => ({ error: "nichts" })),
    },
    factory: fake.factory,
    ...over,
  };
  render(<GeneralMapView {...props} />);
  return { ...fake, props };
}

describe("GeneralMapView", () => {
  it("opens the map at the fallback view without objects of an Einsatz", async () => {
    localStorage.removeItem(`einsatz:lastView:${GENERAL_MAP_KEY}`);
    const { create, adapter } = renderView();

    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][1]).toMatchObject({
      initialView: FALLBACK_VIEW,
      tileUrl: "/kacheln/{source}/{z}/{x}/{y}.png",
    });
    expect(adapter.setMarker).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Lagekarte" })).toBeVisible();
  });

  it("opens at the Standardausschnitt der Organisation and returns to it", async () => {
    localStorage.removeItem(`einsatz:lastView:${GENERAL_MAP_KEY}`);
    const view = { lat: 49, lng: 9.3, zoom: 13 };
    const { create, adapter } = renderView({ organizationDefaultView: view });
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][1].initialView).toEqual(view);

    await userEvent.click(
      screen.getByRole("button", { name: "Zum Standard-Ausschnitt zurück" }),
    );

    await waitFor(() =>
      expect(adapter.setView).toHaveBeenLastCalledWith(
        expect.objectContaining(view),
      ),
    );
  });

  it("searches addresses with the given geocoder", async () => {
    const onGeocode = vi.fn(async () => [
      { label: "Marktplatz, Steinheim", lat: 48.96, lng: 9.28 },
    ]);
    renderView({ onGeocode });

    await userEvent.type(
      screen.getByRole("textbox", { name: /Suche/i }),
      "Marktplatz",
    );

    expect(
      await screen.findByText("Marktplatz, Steinheim", {}, { timeout: 2000 }),
    ).toBeVisible();
    expect(onGeocode).toHaveBeenCalledWith("Marktplatz");
  });

  it("says when no Einsatz runs", () => {
    renderView();

    expect(screen.getByText("Kein Einsatz läuft")).toBeVisible();
  });

  it("switches into a running or prepared Einsatz", async () => {
    renderView({
      running: [
        { id: "op-1", name: "Test", status: "active", kind: "single" },
        { id: "op-2", name: "Stadtfest", status: "planned", kind: "frame" },
      ],
    });

    await userEvent.click(
      screen.getByRole("button", { name: /Einsätze \(2\)/ }),
    );

    const menu = await screen.findByRole("menu");
    expect(
      within(menu).getByRole("menuitem", { name: /Test/ }),
    ).toHaveAttribute("href", "/rahmeneinsaetze/op-1");
    expect(
      within(menu).getByRole("menuitem", { name: "Stadtfest" }),
    ).toHaveAttribute("href", "/rahmeneinsaetze/op-2");
    expect(within(menu).getByText("Laufend")).toBeVisible();
    expect(within(menu).getByText("In Vorbereitung")).toBeVisible();
  });

  it("links to the Übersicht and marks waiting admin notices", () => {
    renderView({ hasAdminNotices: true });

    expect(
      screen.getByRole("link", { name: "Übersicht (Hinweise warten)" }),
    ).toHaveAttribute("href", "/uebersicht");
  });
});
