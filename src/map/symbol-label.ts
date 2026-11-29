import "./live-dot.css";
import {
  fmsStatusColor,
  fmsStatusText,
  isFmsStatus,
  isSpeechRequest,
  speechRequestColor,
  speechRequestText,
} from "@/vehicles/fms";
import { type LiveState, liveStateText } from "./live-state";

/** Status und Sprechwunsch eines mit dem Kartenzeichen verknüpften Fahrzeugs. */
export interface SymbolVehicle {
  status: number;
  speechRequest: number | null;
}

/**
 * Das Label eines Kartenzeichens auf der Karte: der Live-Punkt am
 * Funkrufnamen, dahinter der Status eines verknüpften Fahrzeugs und ein
 * offener Sprechwunsch, darunter optional eine zweite Zeile. Als Knoten statt HTML-String, damit eine
 * Bezeichnung mit HTML Text bleibt.
 */
export function symbolLabel(spec: {
  label: string | undefined;
  live: LiveState;
  vehicle?: SymbolVehicle | null;
  /** Eine zweite Zeile, etwa die Fahrzeuge eines Einsatzes. */
  detail?: string;
}): HTMLElement {
  const root = document.createElement("span");
  root.className = "symbol-label";
  // Punkt, Bezeichnung und Status stehen in einer Zeile, die Zweite darunter.
  const row = document.createElement("span");
  row.className = "symbol-label-row";
  root.append(row);
  if (spec.label) {
    row.append(liveDot(spec.live));
    const text = document.createElement("span");
    text.textContent = spec.label;
    row.append(text);
  }
  const { vehicle } = spec;
  if (vehicle) {
    const status = vehicle.status;
    row.append(
      badge(
        String(status),
        isFmsStatus(status) ? fmsStatusColor(status) : "gray",
        `Status ${status} – ${isFmsStatus(status) ? fmsStatusText(status) : "unbekannt"}`,
      ),
    );
    if (isSpeechRequest(vehicle.speechRequest)) {
      const request = vehicle.speechRequest;
      row.append(
        badge(
          String(request),
          speechRequestColor(request),
          speechRequestText(request),
        ),
      );
    }
  }
  if (spec.detail) {
    const detail = document.createElement("span");
    detail.className = "symbol-label-detail";
    detail.textContent = spec.detail;
    root.append(detail);
  }
  return root;
}

function liveDot(state: LiveState): HTMLElement {
  const dot = document.createElement("span");
  dot.className = `live-dot live-dot--${state}`;
  dot.setAttribute("role", "img");
  dot.setAttribute("aria-label", liveStateText(state));
  return dot;
}

function badge(text: string, color: string, title: string): HTMLElement {
  const el = document.createElement("span");
  el.className = `fms-badge fms-badge--${color}`;
  el.textContent = text;
  el.title = title;
  return el;
}
