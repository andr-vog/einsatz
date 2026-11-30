import L from "leaflet";
import "./location-popup.css";
import type { LatLng } from "./view";

/**
 * Die Standortanzeige als Leaflet-Popup am angeklickten Punkt. Den Inhalt
 * liefert die App als fertiges Element; ein weiterer Klick versetzt das eine
 * Popup, statt ein zweites zu öffnen.
 */
export function createLocationPopup(map: L.Map) {
  let popup: L.Popup | null = null;
  let onClose: (() => void) | null = null;
  let resizeObserver: ResizeObserver | null = null;

  const stopObserving = () => {
    resizeObserver?.disconnect();
    resizeObserver = null;
  };

  const closedByUser = () => {
    stopObserving();
    popup = null;
    const report = onClose;
    onClose = null;
    report?.();
  };

  return {
    show(position: LatLng, content: HTMLElement, close: () => void) {
      onClose = close;
      if (popup) {
        if (popup.getContent() !== content) popup.setContent(content);
        popup.setLatLng([position.lat, position.lng]);
        popup.update();
        return;
      }
      popup = L.popup({
        className: "location-popup",
        maxWidth: 320,
        autoPanPadding: [16, 16],
      })
        .setLatLng([position.lat, position.lng])
        .setContent(content);
      popup.on("remove", closedByUser);
      // Wächst der Inhalt (eine Antwort auf „What3Words“), misst Leaflet das
      // Popup sonst nicht neu und schiebt die Karte nicht nach.
      resizeObserver =
        typeof ResizeObserver === "undefined"
          ? null
          : new ResizeObserver(() => popup?.update());
      resizeObserver?.observe(content);
      popup.openOn(map);
      popup
        .getElement()
        ?.querySelector(".leaflet-popup-close-button")
        ?.setAttribute("aria-label", "Standortanzeige schließen");
    },
    hide() {
      if (!popup) return;
      stopObserving();
      popup.off("remove", closedByUser);
      popup.remove();
      popup = null;
      onClose = null;
    },
  };
}
