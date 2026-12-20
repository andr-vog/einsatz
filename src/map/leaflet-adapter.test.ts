import L from "leaflet";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HAMBURG, mountLeafletMap } from "./leaflet-map.fixtures";

const KML_POINT = `<?xml version="1.0"?>
  <kml xmlns="http://www.opengis.net/kml/2.2"><Document>
    <Placemark><Point><coordinates>9.99,53.55,0</coordinates></Point></Placemark>
  </Document></kml>`;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("places the zoom control bottom right on every map", () => {
  const { container } = mountLeafletMap();

  const zoom = container.querySelector(".leaflet-control-zoom");
  expect(zoom?.closest(".leaflet-bottom.leaflet-right")).not.toBeNull();
});

it("labels the zoom buttons in German", () => {
  const { container } = mountLeafletMap();

  expect(
    container
      .querySelector(".leaflet-control-zoom-in")
      ?.getAttribute("aria-label"),
  ).toBe("Vergrößern");
  expect(
    container
      .querySelector(".leaflet-control-zoom-out")
      ?.getAttribute("aria-label"),
  ).toBe("Verkleinern");
});

it("gives its drawing hints in German", () => {
  const { adapter, container } = mountLeafletMap();

  adapter.startDrawing("polygon", () => {});

  expect(container.textContent).toContain(
    "Platziere den ersten Marker mit Klick",
  );
});

// Auf der Vollbild-Karte wird der globale Footer ausgeblendet; Impressum und
// Datenschutz müssen daher über die Attributionsleiste erreichbar sein.
it("links Impressum and Datenschutz in the attribution bar", () => {
  const { container } = mountLeafletMap();

  const attribution = container.querySelector(".leaflet-control-attribution");
  expect(attribution?.innerHTML).toContain('href="/impressum"');
  expect(attribution?.innerHTML).toContain('href="/datenschutz"');
});

it("shows the map styles to choose from", () => {
  const { container } = mountLeafletMap();

  expect(container.querySelector(".leaflet-control-layers")).not.toBeNull();
  expect(container.querySelector("img.leaflet-tile")).not.toBeNull();
});

// Leaflet misst den Container nur bei window-resize neu. Öffnet sich das
// Kartenpanel daneben, ändert sich nur die Container-Breite – ohne erneutes
// Vermessen bliebe ein grauer, ungefüllter Streifen. Der Adapter beobachtet den
// Container daher selbst.
it("invalidates the map size when its container resizes", () => {
  const captured: { fireResize?: () => void } = {};
  const observe = vi.fn();
  const disconnect = vi.fn();
  class MockResizeObserver {
    constructor(cb: () => void) {
      captured.fireResize = cb;
    }
    observe = observe;
    disconnect = disconnect;
    unobserve = vi.fn();
  }
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  const invalidateSize = vi.spyOn(L.Map.prototype, "invalidateSize");
  const { container, unmount } = mountLeafletMap();

  expect(observe).toHaveBeenCalledWith(container);

  invalidateSize.mockClear();
  captured.fireResize?.();
  expect(invalidateSize).toHaveBeenCalled();

  unmount();
  expect(disconnect).toHaveBeenCalled();
});

it("draws a KML-Ebene and takes it off again", () => {
  const { adapter, container } = mountLeafletMap();
  const points = () => container.querySelectorAll(".kml-point");

  adapter.setKmlOverlay("k1", { content: KML_POINT, visible: true });
  expect(points()).toHaveLength(1);

  adapter.removeKmlOverlay("k1");
  expect(points()).toHaveLength(0);
});

describe("view extent", () => {
  // Bodenauflösung der Web-Mercator-Kacheln: Erdumfang / (256 · 2^zoom), mal cos(lat).
  const metersPerPixel = (lat: number, zoom: number) =>
    (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** zoom);

  const within5Percent = (actual: number, expected: number) =>
    expect(Math.abs(actual / expected - 1)).toBeLessThan(0.05);

  it("measures the whole map area in meters on the ground", () => {
    const { adapter } = mountLeafletMap(HAMBURG, { width: 800, height: 600 });

    const extent = adapter.getViewExtent();

    const m = metersPerPixel(53.55, 13);
    expect(extent.lat).toBeCloseTo(53.55, 5);
    expect(extent.lng).toBeCloseTo(9.99, 5);
    within5Percent(extent.widthM, 800 * m);
    within5Percent(extent.heightM, 600 * m);
  });

  it("measures the width along the parallel when the map shows a continent", () => {
    const { adapter } = mountLeafletMap(
      { lat: 50, lng: 10, zoom: 3 },
      { width: 2560, height: 1440 },
    );

    within5Percent(
      adapter.getViewExtent().widthM,
      2560 * metersPerPixel(50, 3),
    );
  });

  it("measures more than the whole world when the map shows it repeated", () => {
    const { adapter } = mountLeafletMap(
      { lat: 0, lng: 0, zoom: 1 },
      { width: 2560, height: 1440 },
    );

    within5Percent(adapter.getViewExtent().widthM, 2560 * metersPerPixel(0, 1));
  });
});

describe("click on the Lagekarte", () => {
  const KML_LINE = `<?xml version="1.0"?>
    <kml xmlns="http://www.opengis.net/kml/2.2"><Document>
      <Placemark><LineString><coordinates>9.98,53.55,0 10.0,53.55,0</coordinates></LineString></Placemark>
    </Document></kml>`;

  function mountClickable() {
    const onMapClick = vi.fn();
    const onBareMapClick = vi.fn();
    const mounted = mountLeafletMap(HAMBURG, undefined, {
      onMapClick,
      onBareMapClick,
    });
    return { ...mounted, onMapClick, onBareMapClick };
  }

  /** A click in the middle of the 800 × 600 map, on HAMBURG. */
  const clickMiddle = (target: Element) =>
    target.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: 400, clientY: 300 }),
    );

  it("reports a click on the bare map with its position, also as a click", () => {
    const { container, onMapClick, onBareMapClick } = mountClickable();
    clickMiddle(container);

    expect(onMapClick).toHaveBeenCalledTimes(1);
    expect(onBareMapClick).toHaveBeenCalledTimes(1);
    const [position] = onBareMapClick.mock.calls[0];
    expect(position.lat).toBeCloseTo(HAMBURG.lat, 4);
    expect(position.lng).toBeCloseTo(HAMBURG.lng, 4);
  });

  it("reports a click on a copy of the world with a longitude within ±180°", () => {
    const onBareMapClick = vi.fn();
    const { container } = mountLeafletMap(
      { ...HAMBURG, lng: HAMBURG.lng + 360 },
      undefined,
      { onBareMapClick },
    );
    clickMiddle(container);

    const [position] = onBareMapClick.mock.calls[0];
    expect(position.lng).toBeCloseTo(HAMBURG.lng, 4);
  });

  it("reports a click on a Bereich only as a click, for placing", () => {
    const { adapter, container, onMapClick, onBareMapClick } = mountClickable();
    adapter.setArea("a1", {
      geometry: {
        shape: "circle",
        center: { lat: HAMBURG.lat, lng: HAMBURG.lng },
        radius: 300,
      },
      color: "#e2001a",
      opacity: 0.4,
      label: "",
    });
    clickMiddle(container.querySelector("path.leaflet-interactive")!);

    expect(onMapClick).toHaveBeenCalledTimes(1);
    expect(onBareMapClick).not.toHaveBeenCalled();
  });

  it("reports a click on a KML-Ebene only as a click", () => {
    const { adapter, container, onMapClick, onBareMapClick } = mountClickable();
    adapter.setKmlOverlay("k1", { content: KML_LINE, visible: true });
    clickMiddle(container.querySelector("path.leaflet-interactive")!);

    expect(onMapClick).toHaveBeenCalledTimes(1);
    expect(onBareMapClick).not.toHaveBeenCalled();
  });

  it("reports a click on a Bild-Overlay only as a click", () => {
    const { adapter, container, onMapClick, onBareMapClick } = mountClickable();
    adapter.setImageOverlay("i1", {
      imageUrl: "/img/i1",
      placement: {
        centerLat: HAMBURG.lat,
        centerLng: HAMBURG.lng,
        scaleM: 300,
        rotationDeg: 0,
        opacity: 1,
      },
      aspect: 1,
      visible: true,
    });
    clickMiddle(container);

    expect(onMapClick).toHaveBeenCalledTimes(1);
    expect(onBareMapClick).not.toHaveBeenCalled();
  });

  it("does not take a click on the Bezeichnung of a Kartenzeichen for the bare map", () => {
    const { adapter, container, onBareMapClick } = mountClickable();
    adapter.setMarker("s1", {
      lat: HAMBURG.lat,
      lng: HAMBURG.lng + 0.001,
      iconUrl: "data:image/svg+xml,A",
      label: "83/1",
    });
    const label = container.querySelector<HTMLElement>(".leaflet-tooltip")!;
    vi.spyOn(label, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 380, y: 290, width: 40, height: 20 }),
    );
    clickMiddle(container);

    expect(onBareMapClick).not.toHaveBeenCalled();
  });

  it("does not report a click on a Kartenzeichen at all", () => {
    const { adapter, container, onMapClick, onBareMapClick } = mountClickable();
    adapter.setMarker("s1", {
      lat: HAMBURG.lat,
      lng: HAMBURG.lng,
      iconUrl: null,
      label: "83/1",
      onClick: () => {},
    });
    clickMiddle(container.querySelector(".leaflet-marker-icon")!);

    expect(onMapClick).not.toHaveBeenCalled();
    expect(onBareMapClick).not.toHaveBeenCalled();
  });

  it("shows the Standortanzeige at a point and hides it again", () => {
    const { adapter, container } = mountLeafletMap();
    const content = document.createElement("div");
    const onClose = vi.fn();

    adapter.showLocation(HAMBURG, content, onClose);
    expect(container.querySelector(".location-popup")?.contains(content)).toBe(
      true,
    );
    adapter.hideLocation();
    expect(container.querySelector(".location-popup")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});
