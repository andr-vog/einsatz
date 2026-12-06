import { describe, expect, it, vi } from "vitest";
import type { MarkerSpec } from "./adapter";
import { mountLeafletMap } from "./leaflet-map.fixtures";
import { markerVisualSignature } from "./leaflet-markers";
import { SITE_PIN_SIZE, sitePinDataUrl } from "./site-pin";

describe("markerVisualSignature", () => {
  const marker = (over: Partial<MarkerSpec> = {}): MarkerSpec => ({
    lat: 53.55,
    lng: 9.99,
    iconUrl: "data:image/svg+xml,A",
    opacity: 1,
    ...over,
  });

  it("ignores callback identity and position", () => {
    expect(markerVisualSignature(marker({ onClick: () => {} }))).toBe(
      markerVisualSignature(marker({ onClick: () => {}, lat: 10, lng: 20 })),
    );
  });

  it("changes when the icon, opacity or label changes", () => {
    expect(markerVisualSignature(marker())).not.toBe(
      markerVisualSignature(marker({ iconUrl: "data:image/svg+xml,B" })),
    );
    expect(markerVisualSignature(marker())).not.toBe(
      markerVisualSignature(marker({ opacity: 0.4 })),
    );
    expect(markerVisualSignature(marker())).not.toBe(
      markerVisualSignature(marker({ label: "83/1" })),
    );
  });

  it("changes when the icon size changes", () => {
    expect(markerVisualSignature(marker({ iconSize: [60, 44] }))).not.toBe(
      markerVisualSignature(marker({ iconSize: [36, 36] })),
    );
  });

  it("changes when the marker turns into a pin or back", () => {
    expect(markerVisualSignature(marker())).not.toBe(
      markerVisualSignature(marker({ pin: "unerledigt" })),
    );
  });

  it("changes when the detail line changes", () => {
    const base = marker({ label: "E 3", detail: "RK 83/1" });
    expect(markerVisualSignature(base)).not.toBe(
      markerVisualSignature({ ...base, detail: "RK 83/1, RK 85/1" }),
    );
  });

  it("changes when the Live-Punkt or the vehicle's status changes", () => {
    const base = marker({ label: "83/1", live: "live" });
    expect(markerVisualSignature(base)).not.toBe(
      markerVisualSignature({ ...base, live: "stale" }),
    );
    expect(markerVisualSignature(base)).not.toBe(
      markerVisualSignature({
        ...base,
        vehicle: { status: 3, speechRequest: null },
      }),
    );
  });
});

describe("leaflet marker label", () => {
  const spec = { lat: 53.55, lng: 9.99, iconUrl: "data:image/svg+xml,A" };

  it("places the label as a box centred below the symbol icon", () => {
    const { adapter, container } = mountLeafletMap();
    adapter.setMarker("s1", { ...spec, label: "83/1" });

    const tooltip = container.querySelector<HTMLElement>(
      ".leaflet-tooltip-bottom",
    );
    const icon = container.querySelector<HTMLElement>(".leaflet-marker-icon");
    expect(tooltip).not.toBeNull();
    expect(icon).not.toBeNull();
    expect(tooltip?.textContent).toBe("83/1");
    // Eigene Klasse als CSS-Haken (weißer Kasten, kleine Schrift).
    expect(tooltip?.classList.contains("kartenzeichen-label")).toBe(true);

    // Obere Kante eines Leaflet-Elements: translate3d(…, Y) oder (in jsdom
    // ohne 3D-Transform) das inline-top, jeweils plus margin-top (der Anker).
    const px = (v: string) => Number.parseFloat(v) || 0;
    const topEdge = (el: HTMLElement) => {
      const t = /translate3d\([^,]+,\s*(-?\d+(?:\.\d+)?)px/.exec(
        el.style.transform,
      );
      const base = t ? Number(t[1]) : px(el.style.top);
      return base + px(el.style.marginTop);
    };
    const iconBottom = topEdge(icon!) + px(icon!.style.height); // iconSize.y = 40

    // Der Kasten schließt dicht an das Zeichen an: Er beginnt knapp über der
    // unteren Kante des Icons, deren letzte Pixel das SVG leer lässt.
    const gap = topEdge(tooltip!) - iconBottom;
    expect(gap).toBeGreaterThanOrEqual(-6);
    expect(gap).toBeLessThanOrEqual(0);
  });

  it("draws the sign at its own size, centred on the position", () => {
    const { adapter, container } = mountLeafletMap();
    adapter.setMarker("s1", { ...spec, iconSize: [60, 44] });
    const icon = container.querySelector<HTMLElement>(".leaflet-marker-icon");
    expect(icon?.style.width).toBe("60px");
    expect(icon?.style.height).toBe("44px");
    expect(icon?.style.marginLeft).toBe("-30px");
    expect(icon?.style.marginTop).toBe("-22px");
  });

  it("keeps the label box right below a sign of any size", () => {
    const { adapter, container } = mountLeafletMap();
    adapter.setMarker("s1", { ...spec, iconSize: [60, 44], label: "RTW 1" });
    const tooltip = container.querySelector<HTMLElement>(
      ".leaflet-tooltip-bottom",
    );
    const icon = container.querySelector<HTMLElement>(".leaflet-marker-icon");
    const px = (v: string) => Number.parseFloat(v) || 0;
    const topEdge = (el: HTMLElement) => {
      const t = /translate3d\([^,]+,\s*(-?\d+(?:\.\d+)?)px/.exec(
        el.style.transform,
      );
      return (t ? Number(t[1]) : px(el.style.top)) + px(el.style.marginTop);
    };
    const gap = topEdge(tooltip!) - (topEdge(icon!) + px(icon!.style.height));
    expect(gap).toBeGreaterThanOrEqual(-6);
    expect(gap).toBeLessThanOrEqual(0);
  });

  it("draws a Kartenzeichen without tactical sign as the box itself, clickable and draggable", () => {
    const { adapter, container } = mountLeafletMap();
    const onClick = vi.fn();
    adapter.setMarker("s1", {
      lat: 53.55,
      lng: 9.99,
      iconUrl: null,
      label: "Zugtrupp",
      live: "none",
      draggable: true,
      onClick,
    });

    const marker = container.querySelector<HTMLElement>(
      ".leaflet-marker-icon.kartenzeichen-box",
    );
    expect(marker).not.toBeNull();
    expect(marker?.textContent).toBe("Zugtrupp");
    expect(marker?.querySelector("img")).toBeNull();
    expect(container.querySelector(".leaflet-tooltip")).toBeNull();
    expect(marker?.classList.contains("leaflet-marker-draggable")).toBe(true);
    marker?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onClick).toHaveBeenCalled();

    // Bekommt es ein Zeichen, wird wieder das Zeichen mit Kasten darunter daraus.
    adapter.setMarker("s1", { ...spec, label: "Zugtrupp" });
    expect(container.querySelector(".kartenzeichen-box")).toBeNull();
    expect(
      container.querySelector(".leaflet-tooltip-bottom")?.textContent,
    ).toBe("Zugtrupp");
  });

  it("shows a Bezeichnung containing HTML as text, also after it changes", () => {
    const { adapter, container } = mountLeafletMap();
    const tooltip = () =>
      container.querySelector<HTMLElement>(".leaflet-tooltip-bottom");

    adapter.setMarker("s1", { ...spec, label: "<img src=x onerror=alert(1)>" });
    expect(tooltip()?.textContent).toBe("<img src=x onerror=alert(1)>");
    expect(tooltip()?.querySelector("img")).toBeNull();

    adapter.setMarker("s1", { ...spec, label: "<b>neu</b>" });
    expect(tooltip()?.textContent).toBe("<b>neu</b>");
    expect(tooltip()?.querySelector("b")).toBeNull();
  });

  it("puts the Live-Punkt before the Bezeichnung and the vehicle's status after it, and updates both", () => {
    const { adapter, container } = mountLeafletMap();
    const tooltip = () =>
      container.querySelector<HTMLElement>(".leaflet-tooltip-bottom");

    adapter.setMarker("s1", {
      ...spec,
      label: "RK 83/1",
      live: "live",
      vehicle: { status: 2, speechRequest: null },
    });
    expect(tooltip()?.querySelector(".live-dot--live")).not.toBeNull();
    expect(tooltip()?.textContent).toBe("RK 83/12");

    adapter.setMarker("s1", {
      ...spec,
      label: "RK 83/1",
      live: "stale",
      vehicle: { status: 4, speechRequest: 5 },
    });
    expect(tooltip()?.querySelector(".live-dot--stale")).not.toBeNull();
    expect(
      [...(tooltip()?.querySelectorAll(".fms-badge") ?? [])].map(
        (b) => b.textContent,
      ),
    ).toEqual(["4", "5"]);
  });

  it("shows a linked vehicle's status even on a symbol without Bezeichnung", () => {
    const { adapter, container } = mountLeafletMap();
    adapter.setMarker("s1", {
      ...spec,
      vehicle: { status: 6, speechRequest: null },
    });
    expect(
      container.querySelector(".leaflet-tooltip-bottom .fms-badge")
        ?.textContent,
    ).toBe("6");
  });
});

describe("leaflet site pin", () => {
  const pin = {
    lat: 53.55,
    lng: 9.99,
    iconUrl: sitePinDataUrl("unerledigt"),
    pin: "unerledigt" as const,
    label: "E 3 Verletzter Läufer",
  };
  const px = (v: string) => Number.parseFloat(v) || 0;

  it("stands with its tip on the position at a fixed size", () => {
    const { adapter, container } = mountLeafletMap();
    adapter.setMarker("s1", pin);
    const icon = container.querySelector<HTMLElement>(".leaflet-marker-icon");
    expect(icon?.style.width).toBe(`${SITE_PIN_SIZE.width}px`);
    expect(icon?.style.height).toBe(`${SITE_PIN_SIZE.height}px`);
    // Leaflet rückt das Icon um den Anker zurück: die Spitze unten mittig.
    expect(px(icon!.style.marginLeft)).toBe(-SITE_PIN_SIZE.width / 2);
    expect(px(icon!.style.marginTop)).toBe(-SITE_PIN_SIZE.height);
  });

  it("puts the box beside the pin's head, not below it", () => {
    const { adapter, container } = mountLeafletMap();
    adapter.setMarker("s1", pin);
    const tooltip = container.querySelector<HTMLElement>(
      ".leaflet-tooltip-right.kartenzeichen-label",
    );
    expect(tooltip?.textContent).toBe("E 3 Verletzter Läufer");
    expect(container.querySelector(".leaflet-tooltip-bottom")).toBeNull();
  });

  it("changes its colour when the Einsatz moves on", () => {
    const { adapter, container } = mountLeafletMap();
    adapter.setMarker("s1", pin);
    adapter.setMarker("s1", {
      ...pin,
      iconUrl: sitePinDataUrl("laufend"),
      pin: "laufend",
    });
    const icon = container.querySelector<HTMLImageElement>(
      ".leaflet-marker-icon",
    );
    expect(icon?.src).toBe(sitePinDataUrl("laufend"));
    expect(container.querySelectorAll(".leaflet-marker-icon")).toHaveLength(1);
  });

  it("is clickable and draggable like any Kartenzeichen", () => {
    const { adapter, container } = mountLeafletMap();
    const onClick = vi.fn();
    adapter.setMarker("s1", { ...pin, draggable: true, onClick });
    const icon = container.querySelector<HTMLElement>(".leaflet-marker-icon");
    expect(icon?.classList.contains("leaflet-marker-draggable")).toBe(true);
    icon?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onClick).toHaveBeenCalled();
  });

  it("becomes a symbol with the box below again when it is no longer a pin", () => {
    const { adapter, container } = mountLeafletMap();
    adapter.setMarker("s1", pin);
    adapter.setMarker("s1", {
      ...pin,
      iconUrl: "data:image/svg+xml,A",
      pin: null,
    });
    const icon = container.querySelector<HTMLElement>(".leaflet-marker-icon");
    expect(icon?.style.width).toBe("40px");
    expect(container.querySelector(".leaflet-tooltip-bottom")).not.toBeNull();
  });
});

describe("leaflet marker drag", () => {
  const spec = { lat: 53.55, lng: 9.99, iconUrl: "data:image/svg+xml,A" };
  // Leaflet erkennt die linke Taste an `which`, das jsdom nicht setzt.
  const mouse = (type: string, target: Element, x: number) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x });
    Object.defineProperty(event, "which", { value: 1 });
    target.dispatchEvent(event);
  };

  it("keeps the dragged position when an update arrives mid-drag", () => {
    const { adapter, container } = mountLeafletMap();
    const dropped: { lat: number; lng: number }[] = [];
    const draggable = {
      ...spec,
      draggable: true,
      onDragEnd: (p: { lat: number; lng: number }) => dropped.push(p),
    };
    adapter.setMarker("s1", draggable);
    const icon = container.querySelector<HTMLElement>(".leaflet-marker-icon");

    mouse("mousedown", icon!, 100);
    mouse("mousemove", icon!, 200);
    adapter.setMarker("s1", draggable);
    mouse("mouseup", icon!, 200);

    expect(dropped).toHaveLength(1);
    expect(dropped[0].lng).toBeGreaterThan(spec.lng);
  });

  it("follows updates again once the drag has ended", () => {
    const { adapter, container } = mountLeafletMap();
    const draggable = { ...spec, draggable: true, onDragEnd: () => {} };
    adapter.setMarker("s1", draggable);
    const icon = container.querySelector<HTMLElement>(".leaflet-marker-icon");
    mouse("mousedown", icon!, 100);
    mouse("mousemove", icon!, 200);
    mouse("mouseup", icon!, 200);
    const left = () => icon!.style.left;
    const droppedAt = left();

    adapter.setMarker("s1", draggable);

    expect(left()).not.toBe(droppedAt);
  });
});
