import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubMatchMedia } from "@/test/match-media";
import {
  act,
  render,
  routerReplace,
  screen,
  waitFor,
  within,
} from "@/test/render";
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
  describe("the start in a new tab", () => {
    beforeEach(() => {
      sessionStorage.clear();
      routerReplace.mockReset();
    });
    afterEach(() => vi.unstubAllGlobals());

    it("moves a PC on to the Lageführung, once", async () => {
      stubMatchMedia(true);
      renderView();
      await waitFor(() =>
        expect(routerReplace).toHaveBeenCalledWith("/uebersicht"),
      );
    });

    it("stays on the Lagekarte on a phone", () => {
      stubMatchMedia(false);
      renderView();
      expect(routerReplace).not.toHaveBeenCalled();
    });

    it("stays on the Lagekarte in the map window", () => {
      stubMatchMedia(true);
      renderView({ mapWindow: true });
      expect(routerReplace).not.toHaveBeenCalled();
    });
  });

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

  it("says that no Einsatz is open", () => {
    renderView();

    expect(screen.getByRole("status")).toHaveTextContent(
      "Aktuell ist kein Einsatz eröffnet.",
    );
    expect(screen.queryByRole("button", { name: /Einsätze/ })).toBeNull();
  });

  it("says so also while one is only prepared", () => {
    renderView({
      running: [
        { id: "op-2", name: "Stadtfest", status: "planned", kind: "frame" },
      ],
    });

    expect(screen.getByRole("status")).toHaveTextContent(
      "Aktuell ist kein Einsatz eröffnet. Einer ist in Vorbereitung.",
    );
  });

  it("says nothing of it while an Einsatz is open", () => {
    renderView({
      running: [{ id: "op-1", name: "Test", status: "active", kind: "single" }],
    });

    expect(screen.queryByText(/kein Einsatz eröffnet/)).toBeNull();
  });

  it("lets Admin and Führung create an Einsatz from the hint", async () => {
    const onCreate = vi.fn(async () => ({}));
    renderView({
      newIncident: { onCreate, onLocate: vi.fn(async () => ({ error: "x" })) },
    });

    await userEvent.click(
      within(screen.getByRole("status")).getByRole("button", {
        name: "Einsatz anlegen",
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Einsatz anlegen",
    });
    await userEvent.type(within(dialog).getByLabelText(/Bezeichnung/), "Brand");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Einsatz anlegen" }),
    );

    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Brand", site: null }),
    );
  });

  it("creates an Einsatz at a point of the map", async () => {
    const onCreate = vi.fn(async () => ({}));
    const { captured, drawn } = renderView({
      newIncident: { onCreate, onLocate: vi.fn(async () => ({ error: "x" })) },
    });
    await waitFor(() => expect(captured.options).toBeDefined());

    act(() => captured.options!.onBareMapClick!({ lat: 48.97, lng: 9.28 }));
    await waitFor(() => expect(drawn.location).not.toBeNull());
    await userEvent.click(
      within(drawn.location!.content).getByRole("button", {
        name: "Einsatz hier anlegen",
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Einsatz anlegen",
    });
    await userEvent.type(within(dialog).getByLabelText(/Bezeichnung/), "Brand");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Einsatz anlegen" }),
    );

    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ site: { lat: 48.97, lng: 9.28 } }),
    );
  });

  it("offers a Führungsassistenz no Einsatz to create", async () => {
    const { captured, drawn } = renderView();
    await waitFor(() => expect(captured.options).toBeDefined());

    act(() => captured.options!.onBareMapClick!({ lat: 48.97, lng: 9.28 }));
    await waitFor(() => expect(drawn.location).not.toBeNull());

    expect(
      within(drawn.location!.content).queryByRole("button", {
        name: "Einsatz hier anlegen",
      }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Einsatz anlegen" }),
    ).toBeNull();
  });

  it("resolves What3Words in the search when it is set up", async () => {
    const positionOf = vi.fn(async () => ({
      words: "gefüllt.kleiner.nachmittag",
      nearestPlace: "Steinheim",
      lat: 48.97,
      lng: 9.28,
    }));
    renderView({
      locationServices: {
        what3words: { wordsAt: vi.fn(), positionOf },
        nearestAddress: vi.fn(async () => ({ error: "nichts" })),
      },
    });

    await userEvent.type(
      screen.getByRole("textbox", { name: "Suche" }),
      "///gefüllt.kleiner.nachmittag",
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "What3Words auflösen" }),
    );

    await waitFor(() =>
      expect(positionOf).toHaveBeenCalledWith("///gefüllt.kleiner.nachmittag"),
    );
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
