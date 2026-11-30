import L from "leaflet";
import { describe, expect, it, vi } from "vitest";
import { mountPlainLeafletMap } from "./leaflet-map.fixtures";
import { createLocationPopup } from "./location-popup";

const HERE = { lat: 53.55, lng: 9.99 };
const THERE = { lat: 53.56, lng: 10.01 };

function setup() {
  const { map, container } = mountPlainLeafletMap();
  const popup = createLocationPopup(map);
  const content = document.createElement("div");
  content.textContent = "53.55000, 9.99000";
  const popups = () => container.querySelectorAll(".location-popup");
  return { map, popup, content, popups };
}

describe("createLocationPopup", () => {
  it("shows the content in one popup at the point", () => {
    const { map, popup, content, popups } = setup();
    popup.show(HERE, content, vi.fn());

    expect(popups()).toHaveLength(1);
    expect(popups()[0].contains(content)).toBe(true);
    const open = (map as unknown as { _popup: L.Popup })._popup;
    expect(open.getLatLng()).toEqual(L.latLng(HERE.lat, HERE.lng));
  });

  it("moves the one popup to the next point without closing it", () => {
    const { map, popup, content, popups } = setup();
    const onClose = vi.fn();
    popup.show(HERE, content, onClose);
    popup.show(THERE, content, onClose);

    expect(popups()).toHaveLength(1);
    const open = (map as unknown as { _popup: L.Popup })._popup;
    expect(open.getLatLng()).toEqual(L.latLng(THERE.lat, THERE.lng));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("reports when the user closes it", () => {
    const { popup, content, popups } = setup();
    const onClose = vi.fn();
    popup.show(HERE, content, onClose);

    popups()[0]
      .querySelector<HTMLElement>(".leaflet-popup-close-button")!
      .click();

    expect(popups()).toHaveLength(0);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("hides without reporting, and can show again", () => {
    const { popup, content, popups } = setup();
    const onClose = vi.fn();
    popup.show(HERE, content, onClose);
    popup.hide();
    popup.hide();

    expect(popups()).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
    popup.show(THERE, content, onClose);
    expect(popups()).toHaveLength(1);
  });

  it("measures itself again when its content grows", () => {
    const observed: { callback?: () => void; target?: Element } = {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          observed.callback = callback;
        }
        observe(target: Element) {
          observed.target = target;
        }
        disconnect() {
          observed.callback = undefined;
        }
      },
    );
    const update = vi.spyOn(L.Popup.prototype, "update");
    const { popup, content } = setup();
    popup.show(HERE, content, vi.fn());
    expect(observed.target).toBe(content);
    update.mockClear();

    observed.callback?.();
    expect(update).toHaveBeenCalledTimes(1);

    popup.hide();
    expect(observed.callback).toBeUndefined();
    vi.unstubAllGlobals();
    update.mockRestore();
  });

  it("names its close button in German", () => {
    const { popup, content, popups } = setup();
    popup.show(HERE, content, vi.fn());
    const close = popups()[0].querySelector(".leaflet-popup-close-button");
    expect(close?.getAttribute("aria-label")).toBe("Standortanzeige schließen");
  });
});
