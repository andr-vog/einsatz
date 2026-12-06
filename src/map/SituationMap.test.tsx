import { type ComponentProps, createRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, waitFor } from "@/test/render";
import type { MarkerSpec } from "./adapter";
import { fakeMapAdapterFactory } from "./adapter.fixtures";
import { readLastView, writeLastView } from "./last-view-storage";
import { SituationMap, type SituationMapHandle } from "./SituationMap";
import type { MapView } from "./view";

type Props = Partial<ComponentProps<typeof SituationMap>>;

const dflt: MapView = { lat: 3, lng: 4, zoom: 8 };

/**
 * Renders the map on a fake adapter showing zoom 14. `update` re-renders it
 * with the same base props and the given ones, as a live refresh does.
 */
function renderMap(over: Props = {}) {
  const fake = fakeMapAdapterFactory({ lat: 5, lng: 6, zoom: 14 });
  const base = {
    frameOperationId: "op-x",
    frameOperationDefaultView: dflt,
    organizationDefaultView: null,
    tileUrl: "https://tiles.example/{z}/{x}/{y}.png",
    factory: fake.factory,
  };
  const { rerender } = render(<SituationMap {...base} {...over} />);
  const update = (next: Props) =>
    rerender(<SituationMap {...base} {...next} />);
  const ready = () =>
    waitFor(() => expect(fake.captured.options).toBeDefined());
  return { ...fake, update, ready };
}

/** The spec of the marker set last. */
const lastMarker = (adapter: { setMarker: { mock: { calls: unknown[][] } } }) =>
  adapter.setMarker.mock.calls.at(-1)![1] as MarkerSpec;

const symbol = { id: "s1", lat: 1, lng: 2, iconUrl: "u" };

describe("SituationMap", () => {
  beforeEach(() => localStorage.clear());

  it("initialises the map at the frame operation default when there is no local view", async () => {
    const { captured, ready } = renderMap();
    await ready();
    expect(captured.options?.initialView).toEqual(dflt);
  });

  it("initialises the map at the organisation's Standardausschnitt when the Rahmeneinsatz has none", async () => {
    const organization: MapView = { lat: 48.9, lng: 9.3, zoom: 13 };
    const { captured, ready } = renderMap({
      frameOperationDefaultView: null,
      organizationDefaultView: organization,
    });
    await ready();
    expect(captured.options?.initialView).toEqual(organization);
  });

  it("prefers the browser-local last view over the frame operation default", async () => {
    const local: MapView = { lat: 1, lng: 2, zoom: 17 };
    writeLastView("op-x", local);
    const { captured, ready } = renderMap();
    await ready();
    expect(captured.options?.initialView).toEqual(local);
  });

  it("passes the app's tile address to the adapter", async () => {
    const { captured, ready } = renderMap();
    await ready();
    expect(captured.options?.tileUrl).toBe(
      "https://tiles.example/{z}/{x}/{y}.png",
    );
  });

  it("persists the current view locally when the map moves", async () => {
    const { captured, ready } = renderMap();
    await ready();
    captured.options?.onViewChange?.({ lat: 9, lng: 9, zoom: 9 });
    expect(readLastView("op-x")).toEqual({ lat: 9, lng: 9, zoom: 9 });
  });

  it("starts at a given view instead, without reading or writing the local view", async () => {
    writeLastView("op-x", { lat: 1, lng: 2, zoom: 17 });
    const onViewChange = vi.fn();
    const shown: MapView = { lat: 48.9, lng: 9.2, zoom: 15 };
    const { captured, ready } = renderMap({ initialView: shown, onViewChange });
    await ready();
    expect(captured.options?.initialView).toEqual(shown);
    captured.options?.onViewChange?.({ lat: 9, lng: 9, zoom: 9 });
    expect(readLastView("op-x")).toEqual({ lat: 1, lng: 2, zoom: 17 });
    expect(onViewChange).toHaveBeenCalledWith({ lat: 9, lng: 9, zoom: 9 });
  });

  it("exposes the adapter's current view through its ref", async () => {
    const mapRef = createRef<SituationMapHandle>();
    const { ready } = renderMap({ ref: mapRef });
    await ready();
    expect(mapRef.current?.getView()).toEqual({ lat: 5, lng: 6, zoom: 14 });
  });

  it("keeps the same map instance across a refresh that changes frameOperationDefaultView identity", async () => {
    const { create, adapter, update } = renderMap({
      frameOperationDefaultView: { lat: 1, lng: 2, zoom: 5 },
    });
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    // router.refresh() liefert ein frisches, wertgleiches defaultView-Objekt:
    update({ frameOperationDefaultView: { lat: 1, lng: 2, zoom: 5 } });
    expect(create).toHaveBeenCalledTimes(1); // nicht neu erzeugt
    expect(adapter.destroy).not.toHaveBeenCalled();
  });

  it("sets a marker for each Kartenzeichen and removes it when the symbol is gone", async () => {
    const { adapter, update } = renderMap({
      symbols: [{ ...symbol, iconUrl: "data:svg1", label: "83/1" }],
    });
    await waitFor(() =>
      expect(adapter.setMarker).toHaveBeenCalledWith(
        "s1",
        expect.objectContaining({
          lat: 1,
          lng: 2,
          iconUrl: "data:svg1",
          label: "83/1",
        }),
      ),
    );
    update({ symbols: [] });
    await waitFor(() =>
      expect(adapter.removeMarker).toHaveBeenCalledWith("s1"),
    );
  });

  it("hands the pin of an own Einsatzstelle to the marker, draggable like any Kartenzeichen", async () => {
    const onMove = vi.fn();
    const { adapter } = renderMap({
      symbols: [
        { ...symbol, iconUrl: "data:pin", pin: "laufend", label: "E 3" },
      ],
      onMove,
    });
    await waitFor(() => expect(adapter.setMarker).toHaveBeenCalled());
    const spec = lastMarker(adapter);
    expect(spec).toMatchObject({ iconUrl: "data:pin", pin: "laufend" });
    expect(spec.draggable).toBe(true);
    act(() => spec.onDragEnd!({ lat: 10, lng: 20 }));
    expect(onMove).toHaveBeenCalledWith("s1", 10, 20);
  });

  it("places the armed composition where the map is clicked", async () => {
    const onPlace = vi.fn();
    const { captured, ready } = renderMap({
      armedComposition: { grundzeichen: "fahrzeug" },
      onPlace,
    });
    await ready();
    captured.options!.onMapClick!({ lat: 50, lng: 8 });
    expect(onPlace).toHaveBeenCalledWith({ grundzeichen: "fahrzeug" }, 50, 8);
  });

  it("does not place anything when nothing is armed", async () => {
    const onPlace = vi.fn();
    const { captured, ready } = renderMap({ armedComposition: null, onPlace });
    await ready();
    captured.options!.onMapClick!({ lat: 50, lng: 8 });
    expect(onPlace).not.toHaveBeenCalled();
  });

  it("moves a symbol when its marker is dragged", async () => {
    const onMove = vi.fn();
    const { adapter } = renderMap({ symbols: [symbol], onMove });
    await waitFor(() => expect(adapter.setMarker).toHaveBeenCalled());
    const spec = lastMarker(adapter);
    expect(spec.draggable).toBe(true);
    act(() => spec.onDragEnd!({ lat: 10, lng: 20 }));
    expect(onMove).toHaveBeenCalledWith("s1", 10, 20);
  });

  it("renders markers non-draggable in read-only mode", async () => {
    const { adapter } = renderMap({ readOnly: true, symbols: [symbol] });
    await waitFor(() => expect(adapter.setMarker).toHaveBeenCalled());
    expect(lastMarker(adapter).draggable).toBe(false);
  });

  it("reports selection when a marker is clicked", async () => {
    const onSelect = vi.fn();
    const { adapter } = renderMap({ symbols: [symbol], onSelect });
    await waitFor(() => expect(adapter.setMarker).toHaveBeenCalled());
    lastMarker(adapter).onClick!();
    expect(onSelect).toHaveBeenCalledWith("s1");
  });

  it("jumps the map to a focus target via setView", async () => {
    const { adapter, update, ready } = renderMap({ focusTarget: null });
    await ready();
    update({ focusTarget: { lat: 50, lng: 8, zoom: 16 } });
    await waitFor(() =>
      expect(adapter.setView).toHaveBeenCalledWith({
        lat: 50,
        lng: 8,
        zoom: 16,
      }),
    );
  });

  it.each([
    { current: 10, expected: 16 },
    { current: 18, expected: 18 },
  ])(
    "zooms in to a zoom-in-only focus target, but not out, from zoom $current",
    async ({ current, expected }) => {
      const { adapter, update, ready } = renderMap({ focusTarget: null });
      await ready();
      adapter.getView = () => ({ lat: 0, lng: 0, zoom: current });
      update({ focusTarget: { lat: 50, lng: 8, zoom: 16, zoomInOnly: true } });
      await waitFor(() =>
        expect(adapter.setView).toHaveBeenCalledWith({
          lat: 50,
          lng: 8,
          zoom: expected,
        }),
      );
    },
  );

  it("reconciles areas: sets each without a click handler and removes when gone", async () => {
    const area = {
      id: "a1",
      geometry: {
        shape: "circle" as const,
        center: { lat: 1, lng: 2 },
        radius: 100,
      },
      color: "#e2001a",
      opacity: 0.4,
      label: "Zone",
    };
    const { adapter, update } = renderMap({ areas: [area] });
    await waitFor(() =>
      expect(adapter.setArea).toHaveBeenCalledWith(
        "a1",
        expect.objectContaining({ color: "#e2001a", opacity: 0.4 }),
      ),
    );
    const spec = adapter.setArea.mock.calls.at(-1)![1] as {
      onClick?: () => void;
    };
    expect(spec.onClick).toBeUndefined();

    update({ areas: [] });
    await waitFor(() => expect(adapter.removeArea).toHaveBeenCalledWith("a1"));
  });

  it("arms drawing a shape and reports the completed geometry", async () => {
    const onDrawComplete = vi.fn();
    const { adapter } = renderMap({ drawShape: "line", onDrawComplete });
    await waitFor(() =>
      expect(adapter.startDrawing).toHaveBeenCalledWith(
        "line",
        expect.any(Function),
      ),
    );
    const onComplete = adapter.startDrawing.mock.calls.at(-1)![1] as (
      g: unknown,
    ) => void;
    const geometry = {
      shape: "line",
      points: [
        { lat: 1, lng: 2 },
        { lat: 3, lng: 4 },
      ],
    };
    onComplete(geometry);
    expect(onDrawComplete).toHaveBeenCalledWith(geometry);
  });

  it("cancels drawing when the shape is disarmed", async () => {
    const { adapter, update } = renderMap({ drawShape: "line" });
    await waitFor(() => expect(adapter.startDrawing).toHaveBeenCalled());
    expect(adapter.cancelDrawing).not.toHaveBeenCalled();

    update({ drawShape: null });

    expect(adapter.cancelDrawing).toHaveBeenCalled();
  });

  it("reconciles KML overlays: sets each with its visibility and removes when gone", async () => {
    const overlay = { id: "k1", content: "<kml/>", visible: true };
    const { adapter, update } = renderMap({ kmlOverlays: [overlay] });
    await waitFor(() =>
      expect(adapter.setKmlOverlay).toHaveBeenCalledWith("k1", {
        content: "<kml/>",
        visible: true,
      }),
    );

    update({ kmlOverlays: [{ ...overlay, visible: false }] });
    await waitFor(() =>
      expect(adapter.setKmlOverlay).toHaveBeenCalledWith("k1", {
        content: "<kml/>",
        visible: false,
      }),
    );

    update({ kmlOverlays: [] });
    await waitFor(() =>
      expect(adapter.removeKmlOverlay).toHaveBeenCalledWith("k1"),
    );
  });

  it("shows exactly the Fahrzeugspuren it is given", async () => {
    const track = {
      id: "s1",
      color: "#1f77b4",
      points: [
        { lat: 1, lng: 2 },
        { lat: 3, lng: 4 },
      ],
    };
    const { adapter, update } = renderMap({ tracks: [track] });
    await waitFor(() =>
      expect(adapter.setTracks).toHaveBeenCalledWith([track]),
    );

    update({ tracks: [] });
    await waitFor(() => expect(adapter.setTracks).toHaveBeenLastCalledWith([]));
  });

  it("reconciles image overlays: sets each with placement and visibility, removes when gone", async () => {
    const placement = {
      centerLat: 53.5,
      centerLng: 9.9,
      scaleM: 500,
      rotationDeg: 20,
      opacity: 0.7,
    };
    const overlay = {
      id: "i1",
      imageUrl: "/img/i1",
      placement,
      aspect: 1.5,
      visible: true,
    };
    const { adapter, update } = renderMap({ imageOverlays: [overlay] });
    await waitFor(() =>
      expect(adapter.setImageOverlay).toHaveBeenCalledWith("i1", {
        imageUrl: "/img/i1",
        placement,
        aspect: 1.5,
        visible: true,
      }),
    );

    update({ imageOverlays: [] });
    await waitFor(() =>
      expect(adapter.removeImageOverlay).toHaveBeenCalledWith("i1"),
    );
  });

  it("starts overlay editing for the editing id and reports placement changes", async () => {
    const onEditImagePlacement = vi.fn();
    const { adapter } = renderMap({
      editingImageId: "i1",
      onEditImagePlacement,
    });
    await waitFor(() =>
      expect(adapter.startImageOverlayEdit).toHaveBeenCalledWith(
        "i1",
        expect.any(Function),
      ),
    );
    const onChange = adapter.startImageOverlayEdit.mock.calls.at(-1)![1] as (
      p: unknown,
    ) => void;
    const placement = {
      centerLat: 1,
      centerLng: 2,
      scaleM: 300,
      rotationDeg: 45,
      opacity: 0.9,
    };
    act(() => onChange(placement));
    expect(onEditImagePlacement).toHaveBeenCalledWith("i1", placement);
  });

  it("stops overlay editing when the editing id is cleared", async () => {
    const { adapter, update } = renderMap({ editingImageId: "i1" });
    await waitFor(() =>
      expect(adapter.startImageOverlayEdit).toHaveBeenCalled(),
    );
    update({ editingImageId: null });
    await waitFor(() =>
      expect(adapter.stopImageOverlayEdit).toHaveBeenCalled(),
    );
  });

  describe("moving a circle", () => {
    const circle = {
      id: "c1",
      geometry: {
        shape: "circle" as const,
        center: { lat: 53.5, lng: 9.9 },
        radius: 250,
      },
      color: "#e8590c",
      opacity: 0.3,
      label: "Zone",
    };
    const other = {
      id: "p1",
      geometry: {
        shape: "polygon" as const,
        points: [{ lat: 1, lng: 2 }],
      },
      color: "#e2001a",
      opacity: 0.4,
      label: "",
    };

    const movingAreas = [circle];

    /** Renders the map while the circle is being moved. */
    async function moving() {
      const map = renderMap({ areas: movingAreas, movingCircleId: "c1" });
      await waitFor(() =>
        expect(map.adapter.startCirclePreview).toHaveBeenCalled(),
      );
      return map;
    }

    it("hides the moving circle from the reconcile and previews it", async () => {
      const { adapter, update } = renderMap({ areas: [circle, other] });
      await waitFor(() => expect(adapter.setArea).toHaveBeenCalledTimes(2));

      update({ areas: [circle, other], movingCircleId: "c1" });
      await waitFor(() =>
        expect(adapter.removeArea).toHaveBeenCalledWith("c1"),
      );
      expect(adapter.startCirclePreview).toHaveBeenLastCalledWith({
        radius: 250,
        color: "#e8590c",
        opacity: 0.3,
      });

      // A live refresh does not bring the circle back.
      adapter.setArea.mockClear();
      update({ areas: [{ ...circle }, other], movingCircleId: "c1" });
      await waitFor(() => expect(adapter.setArea).toHaveBeenCalled());
      expect(adapter.setArea).not.toHaveBeenCalledWith("c1", expect.anything());
      expect(adapter.removeArea).not.toHaveBeenCalledWith("p1");
    });

    it("centres on the circle keeping the zoom", async () => {
      const { adapter } = await moving();
      expect(adapter.setView).toHaveBeenCalledWith({
        lat: 53.5,
        lng: 9.9,
        zoom: 14,
      });
    });

    it("does not re-centre on a live refresh while moving", async () => {
      const { adapter, update } = await moving();
      expect(adapter.setView).toHaveBeenCalledTimes(1);
      update({ areas: [{ ...circle, label: "Neu" }], movingCircleId: "c1" });
      expect(adapter.setView).toHaveBeenCalledTimes(1);
    });

    it("restores the circle when moving ends without a change to areas", async () => {
      const { adapter, update } = await moving();
      expect(adapter.setArea).not.toHaveBeenCalled();

      update({ areas: movingAreas, movingCircleId: null });
      await waitFor(() =>
        expect(adapter.setArea).toHaveBeenCalledWith(
          "c1",
          expect.objectContaining({ geometry: circle.geometry }),
        ),
      );
      expect(adapter.stopCirclePreview).toHaveBeenCalled();
    });

    it.each([
      ["colour", { ...circle, color: "#1971c2" }, { color: "#1971c2" }],
      ["opacity", { ...circle, opacity: 0.6 }, { opacity: 0.6 }],
      [
        "radius",
        { ...circle, geometry: { ...circle.geometry, radius: 400 } },
        { radius: 400 },
      ],
    ])(
      "restarts the preview when the %s changes",
      async (_, changed, preview) => {
        const { adapter, update } = await moving();
        update({ areas: [changed], movingCircleId: "c1" });
        await waitFor(() =>
          expect(adapter.startCirclePreview).toHaveBeenLastCalledWith({
            radius: 250,
            color: "#e8590c",
            opacity: 0.3,
            ...preview,
          }),
        );
      },
    );
  });

  describe("Suchtreffer", () => {
    const HIT = { lat: 53.55, lng: 9.99 };

    it("draws the Suchtreffer", async () => {
      const { drawn } = renderMap({ searchHit: HIT });
      await waitFor(() => expect(drawn.searchHit).toEqual(HIT));
    });

    it("moves it to the next Suchtreffer", async () => {
      const next = { lat: 53.56, lng: 10.01 };
      const { drawn, update } = renderMap({ searchHit: HIT });
      await waitFor(() => expect(drawn.searchHit).toEqual(HIT));
      update({ searchHit: next });
      await waitFor(() => expect(drawn.searchHit).toEqual(next));
    });

    it("removes it when the Suchtreffer is gone", async () => {
      const { drawn, update } = renderMap({ searchHit: HIT });
      await waitFor(() => expect(drawn.searchHit).toEqual(HIT));
      update({ searchHit: null });
      await waitFor(() => expect(drawn.searchHit).toBeNull());
    });

    it("leaves it alone when changes of other users arrive", async () => {
      const { adapter, drawn, update } = renderMap({ searchHit: HIT });
      await waitFor(() => expect(drawn.searchHit).toEqual(HIT));
      update({ searchHit: HIT, symbols: [symbol], areas: [] });
      await waitFor(() => expect(adapter.setMarker).toHaveBeenCalled());
      expect(adapter.setSearchHit).toHaveBeenCalledTimes(1);
      expect(adapter.clearSearchHit).not.toHaveBeenCalled();
    });

    it("draws none on a freshly loaded map", async () => {
      const { drawn, ready } = renderMap();
      await ready();
      expect(drawn.searchHit).toBeNull();
    });
  });

  describe("Standortanzeige", () => {
    const HAMBURG = { lat: 53.55108, lng: 9.99368 };
    const NEXT = { lat: 53.56, lng: 10.01 };

    async function clickBareMap(over: Props = {}, position = HAMBURG) {
      const map = renderMap(over);
      await map.ready();
      act(() => map.captured.options!.onBareMapClick!(position));
      return map;
    }

    it("shows the point in all formats where the bare map is clicked", async () => {
      const { drawn } = await clickBareMap();
      await waitFor(() => expect(drawn.location?.position).toEqual(HAMBURG));
      const content = drawn.location!.content;
      expect(content).toHaveTextContent("53.55108, 9.99368");
      expect(content).toHaveTextContent("53° 33,065′ N, 9° 59,621′ O");
      expect(content).toHaveTextContent("32U NE 65833 34035");
    });

    it("asks no service for it", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      try {
        const { drawn } = await clickBareMap();
        await waitFor(() => expect(drawn.location).not.toBeNull());
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        fetchSpy.mockRestore();
      }
    });

    it("shows it on the read-only map of an Ansichtslink too", async () => {
      const { drawn } = await clickBareMap({ readOnly: true });
      await waitFor(() => expect(drawn.location?.position).toEqual(HAMBURG));
    });

    it("moves to the next click", async () => {
      const { captured, drawn } = await clickBareMap();
      await waitFor(() => expect(drawn.location).not.toBeNull());
      act(() => captured.options!.onBareMapClick!(NEXT));
      await waitFor(() => expect(drawn.location?.position).toEqual(NEXT));
      expect(drawn.location!.content).toHaveTextContent("53.56000, 10.01000");
    });

    it("is gone once the user closes it", async () => {
      const { drawn } = await clickBareMap();
      await waitFor(() => expect(drawn.location).not.toBeNull());
      const { content, onClose } = drawn.location!;
      act(() => onClose());
      await waitFor(() => expect(content).toBeEmptyDOMElement());
    });

    it.each<[string, Props]>([
      [
        "placing a Kartenzeichen",
        { armedComposition: { grundzeichen: "fahrzeug" } },
      ],
      ["drawing a Bereich", { drawShape: "polygon" }],
      ["editing a Bild-Overlay", { editingImageId: "i1" }],
      ["moving a circle", { movingCircleId: "a1" }],
    ])("does not show while %s", async (_, over) => {
      const { adapter } = await clickBareMap(over);
      expect(adapter.showLocation).not.toHaveBeenCalled();
    });

    it("hides once placing starts", async () => {
      const { drawn, update } = await clickBareMap();
      await waitFor(() => expect(drawn.location).not.toBeNull());
      update({ armedComposition: { grundzeichen: "fahrzeug" } });
      await waitFor(() => expect(drawn.location).toBeNull());
    });

    it("offers What3Words and the nearest address with location services", async () => {
      const locationServices = {
        what3words: null,
        nearestAddress: vi.fn(async () => ({ error: "x" })),
      };
      const { drawn } = await clickBareMap({ locationServices });
      await waitFor(() => expect(drawn.location).not.toBeNull());
      const buttons = [...drawn.location!.content.querySelectorAll("button")];
      expect(buttons.map((b) => b.textContent)).toEqual(
        expect.arrayContaining(["What3Words", "Nächste Adresse"]),
      );
      expect(locationServices.nearestAddress).not.toHaveBeenCalled();
    });

    it("offers neither without location services, as in an Ansichtslink", async () => {
      const { drawn } = await clickBareMap();
      await waitFor(() => expect(drawn.location).not.toBeNull());
      expect(drawn.location!.content).not.toHaveTextContent(/What3Words/);
      expect(drawn.location!.content).not.toHaveTextContent(/Nächste Adresse/);
    });

    it("shows none on a freshly loaded map", async () => {
      const { adapter, ready } = renderMap();
      await ready();
      expect(adapter.showLocation).not.toHaveBeenCalled();
    });
  });
});
