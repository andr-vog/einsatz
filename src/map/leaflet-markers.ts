import L from "leaflet";
import "./leaflet-markers.css";
import type { MarkerSpec } from "./adapter";
import { SITE_PIN_SIZE } from "./site-pin";
import { symbolLabel } from "./symbol-label";

/** Kantenlänge (px) eines Kartenzeichen-Markers ohne eigene Größe. */
const MARKER_SIZE = 40;

/** Die Marker der Kartenzeichen, per id gesetzt und entfernt. */
export function createMarkerLayers(map: L.Map) {
  const markers = new Map<string, L.Marker>();
  // Zuletzt gerenderte Signatur je id – erlaubt das Überspringen
  // unveränderter Marker bei jedem Reconcile (kein Flackern).
  const markerSigs = new Map<string, string>();
  // Während des Ziehens gehört die Position der Hand, nicht dem Server.
  const dragged = new Set<string>();

  return {
    set(id: string, spec: MarkerSpec) {
      const existing = markers.get(id);
      if (existing) {
        if (!dragged.has(id)) existing.setLatLng([spec.lat, spec.lng]);
        const sig = markerVisualSignature(spec);
        if (markerSigs.get(id) !== sig) {
          // Nur bei geändertem Icon/Deckkraft/Label neu setzen (setIcon allokiert).
          existing.setIcon(iconFor(spec));
          existing.setOpacity(spec.opacity ?? 1);
          applyLabel(existing, spec);
          markerSigs.set(id, sig);
        }
        return;
      }
      const marker = L.marker([spec.lat, spec.lng], {
        icon: iconFor(spec),
        draggable: spec.draggable ?? false,
        opacity: spec.opacity ?? 1,
      }).addTo(map);
      applyLabel(marker, spec);
      marker.on("dragstart", () => dragged.add(id));
      marker.on("dragend", () => dragged.delete(id));
      const { onDragEnd, onClick } = spec;
      if (onDragEnd) {
        marker.on("dragend", () => {
          const p = marker.getLatLng();
          onDragEnd({ lat: p.lat, lng: p.lng });
        });
      }
      if (onClick) {
        marker.on("click", () => onClick());
      }
      markers.set(id, marker);
      markerSigs.set(id, markerVisualSignature(spec));
    },
    remove(id: string) {
      const marker = markers.get(id);
      if (marker) {
        marker.remove();
        markers.delete(id);
        markerSigs.delete(id);
        dragged.delete(id);
      }
    },
  };
}

/** Abstand (px) zwischen dem Kopf der Stecknadel und ihrem Kasten. */
const PIN_LABEL_GAP = 2;

const iconFor = (spec: MarkerSpec) =>
  spec.pin && spec.iconUrl
    ? // Die Stecknadel einer selbst angelegten Einsatzstelle: feste Größe,
      // die Spitze (unten mittig) genau auf der Position. Der Kasten
      // (direction "right") setzt rechts neben der Mitte des Kopfes an.
      L.icon({
        iconUrl: spec.iconUrl,
        iconSize: [SITE_PIN_SIZE.width, SITE_PIN_SIZE.height],
        iconAnchor: [SITE_PIN_SIZE.width / 2, SITE_PIN_SIZE.height],
        tooltipAnchor: [
          SITE_PIN_SIZE.width / 2 + PIN_LABEL_GAP,
          SITE_PIN_SIZE.headY - SITE_PIN_SIZE.height,
        ],
        className: "einsatzstelle-pin",
      })
    : spec.iconUrl
      ? signIcon(spec.iconUrl, spec.iconSize ?? [MARKER_SIZE, MARKER_SIZE])
      : // Ohne taktisches Zeichen ist der Kasten selbst der Marker: mittig auf
        // der Position, verschiebbar und anklickbar wie ein Zeichen (siehe CSS).
        L.divIcon({
          html: labelOf(spec),
          className: "kartenzeichen-box",
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });

/** Ein taktisches Zeichen in seiner Größe, mittig auf der Position. */
const signIcon = (iconUrl: string, [width, height]: [number, number]) =>
  L.icon({
    iconUrl,
    iconSize: [width, height],
    iconAnchor: [width / 2, height / 2],
    // Der Kasten mit der Bezeichnung (direction "bottom") setzt am Anker an;
    // um die untere Symbolhälfte nach unten gerückt, steht er mittig unter dem
    // Zeichen. 4 px weniger, weil das SVG unten etwas Rand lässt: Zeichen und
    // Kasten sollen eine Einheit ergeben.
    tooltipAnchor: [0, height / 2 - 4],
  });

/** Der Kasten: Live-Punkt, Bezeichnung, Status; ohne alles „Ohne Bezeichnung“. */
const labelOf = (spec: MarkerSpec) =>
  symbolLabel({
    label:
      spec.label ||
      (spec.iconUrl || spec.vehicle ? undefined : "Ohne Bezeichnung"),
    live: spec.live ?? "none",
    vehicle: spec.vehicle,
    detail: spec.detail,
  });

// Mit taktischem Zeichen steht der Kasten als permanentes Tooltip mittig
// unter dem Marker, an einer Stecknadel rechts neben ihrem Kopf; ohne Zeichen
// trägt der Marker ihn selbst (iconFor).
function applyLabel(marker: L.Marker, spec: MarkerSpec) {
  marker.unbindTooltip();
  if (spec.iconUrl && (spec.label || spec.vehicle || spec.detail))
    marker.bindTooltip(labelOf(spec), {
      permanent: true,
      direction: spec.pin ? "right" : "bottom",
      className: "kartenzeichen-label",
    });
}

/**
 * Icon (auch Stecknadel oder nicht), Deckkraft, Bezeichnung, Live-Punkt und Fahrzeugstatus eines
 * Markers – was neu gesetzt werden
 * muss. Die Position wird separat (günstig) aktualisiert; Callbacks
 * (onClick/onDragEnd) wechseln bei jedem Render die Identität, ändern aber
 * nichts am Erscheinungsbild.
 */
export function markerVisualSignature(spec: MarkerSpec): string {
  return JSON.stringify({
    iconUrl: spec.iconUrl,
    iconSize: spec.iconSize,
    pin: spec.pin,
    label: spec.label,
    opacity: spec.opacity,
    live: spec.live,
    vehicle: spec.vehicle,
    detail: spec.detail,
  });
}
