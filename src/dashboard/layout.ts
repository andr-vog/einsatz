import { MAX_TILE_ZOOM, type MapView } from "@/map/view";
import { FMS_STATES, type FmsStatus } from "@/vehicles/fms";

/**
 * Der Aufbau eines Dashboards (Spezifikation 23): Bausteine in einem Raster
 * aus {@link GRID_COLUMNS} Spalten und beliebig vielen Zeilen. Reine Logik
 * ohne React, damit Server (Schemaprüfung beim Speichern) und Browser
 * (Bearbeiten) dieselben Regeln haben.
 */

export const GRID_COLUMNS = 12;
/** Mehr Zeilen braucht kein Bildschirm; schützt vor unsinnigen Werten. */
export const MAX_ROWS = 200;
export const MAX_ROW_SPAN = 24;
export const MAX_WIDGETS = 40;

export const WIDGET_KINDS = [
  "fahrzeuge",
  "statusuebersicht",
  "einsaetze",
  "staerke",
  "patienten",
  "etb",
  "uhr",
  "uhs",
  "bereitstellung",
  "notiz",
  "lagekarte",
] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];

export interface VehiclesSettings {
  /** Welche Fahrzeuge: alle, nur im Pool, nur einem Einsatz zugewiesen. */
  show: "alle" | "pool" | "einsatz";
  /** Nur diese Status; leer heißt alle. */
  states: FmsStatus[];
  /** Nur diese Gliederung bzw. Fahrzeugart; leer heißt alle. */
  organizationalUnit: string;
  vehicleType: string;
  sort: "status" | "funkrufname";
  size: "klein" | "normal" | "gross";
}

export interface StatusSettings {
  /** Nur diese Status; leer heißt alle, die vorkommen. */
  states: FmsStatus[];
}

export interface IncidentsSettings {
  /** Abgeschlossene der letzten so vielen Stunden mit zeigen; 0 heißt nur offene. */
  closedHours: number;
  /** Nur Einsätze dieses Abschnitts (Name); leer heißt alle. */
  section: string;
}

export interface StrengthSettings {
  /** Unter der Summe die letzte Meldung jeder Stelle. */
  stations: boolean;
}

export interface JournalSettings {
  /** Wie viele Einträge höchstens. */
  count: number;
  /** Alle, nur von Hand geschriebene oder nur Funk. */
  show: "alle" | "manuell" | "funk";
}

export interface UhsSettings {
  /** Nur diese UHS (Name); leer heißt alle. */
  station: string;
}

export interface StagingSettings {
  /** Nur dieser Bereitstellungsraum (Name); leer heißt alle. */
  room: string;
}

export interface NoteSettings {
  size: "klein" | "normal" | "gross";
}

export interface MapSettings {
  /** Ein festgehaltener Ausschnitt; null heißt der Standardausschnitt des Rahmeneinsatzes. */
  view: MapView | null;
  /** Bereiche zeigen. */
  areas: boolean;
  /** Sichtbare KML-Ebenen und Bild-Overlays zeigen. */
  overlays: boolean;
}

export interface SettingsOf {
  fahrzeuge: VehiclesSettings;
  statusuebersicht: StatusSettings;
  einsaetze: IncidentsSettings;
  staerke: StrengthSettings;
  patienten: Record<string, never>;
  etb: JournalSettings;
  uhr: Record<string, never>;
  uhs: UhsSettings;
  bereitstellung: StagingSettings;
  notiz: NoteSettings;
  lagekarte: MapSettings;
}

interface WidgetBase {
  /** Eindeutig im Dashboard, z. B. „fahrzeuge-1“. */
  id: string;
  /** Spalte (0–11) und Zeile (ab 0) der linken oberen Ecke. */
  x: number;
  y: number;
  /** Breite in Spalten und Höhe in Zeilen. */
  w: number;
  h: number;
}

export type Widget = {
  [K in WidgetKind]: WidgetBase & { kind: K; settings: SettingsOf[K] };
}[WidgetKind];

export interface DashboardLayout {
  widgets: Widget[];
}

interface KindInfo<K extends WidgetKind> {
  label: string;
  description: string;
  /** Größe eines neu hinzugefügten Bausteins. */
  size: { w: number; h: number };
  /** Kleinste sinnvolle Größe. */
  min: { w: number; h: number };
  defaults: SettingsOf[K];
}

export const WIDGET_INFO: { [K in WidgetKind]: KindInfo<K> } = {
  fahrzeuge: {
    label: "Fahrzeuge",
    description: "Je eingesetztem Fahrzeug Status, Sprechwunsch und Einsatz",
    size: { w: 8, h: 6 },
    min: { w: 2, h: 2 },
    defaults: {
      show: "alle",
      states: [],
      organizationalUnit: "",
      vehicleType: "",
      sort: "status",
      size: "normal",
    },
  },
  statusuebersicht: {
    label: "Statusübersicht",
    description: "Anzahl der Fahrzeuge je Status, Sprechwünsche",
    size: { w: 4, h: 2 },
    min: { w: 2, h: 2 },
    defaults: { states: [] },
  },
  einsaetze: {
    label: "Einsätze",
    description: "Offene Einsätze mit Stichwort, Ort, Fahrzeugen und Alter",
    size: { w: 6, h: 4 },
    min: { w: 3, h: 2 },
    defaults: { closedHours: 0, section: "" },
  },
  staerke: {
    label: "Stärke",
    description: "Summe der Stärkemeldungen, auf Wunsch je Stelle",
    size: { w: 4, h: 3 },
    min: { w: 2, h: 2 },
    defaults: { stations: true },
  },
  patienten: {
    label: "Patienten",
    description: "Patienten in Versorgung und gesamt, nur Zahlen",
    size: { w: 4, h: 2 },
    min: { w: 2, h: 2 },
    defaults: {},
  },
  etb: {
    label: "ETB",
    description: "Die letzten Einträge des Einsatztagebuchs, nur lesend",
    size: { w: 6, h: 4 },
    min: { w: 3, h: 2 },
    defaults: { count: 15, show: "alle" },
  },
  uhr: {
    label: "Uhr",
    description: "Uhrzeit und Dauer des Rahmeneinsatzes",
    size: { w: 4, h: 2 },
    min: { w: 2, h: 2 },
    defaults: {},
  },
  uhs: {
    label: "UHS-Belegung",
    description:
      "Je UHS die Patienten und die Belegung der Bereiche, nur Zahlen",
    size: { w: 4, h: 3 },
    min: { w: 2, h: 2 },
    defaults: { station: "" },
  },
  bereitstellung: {
    label: "Bereitstellung",
    description: "Je Bereitstellungsraum die Fahrzeuge, die dort stehen",
    size: { w: 4, h: 3 },
    min: { w: 2, h: 2 },
    defaults: { room: "" },
  },
  notiz: {
    label: "Notiz",
    description:
      "Freitext zum Rahmeneinsatz, etwa Funkkanäle oder ein Lagehinweis",
    size: { w: 4, h: 2 },
    min: { w: 2, h: 1 },
    defaults: { size: "normal" },
  },
  lagekarte: {
    label: "Lagekarte",
    description: "Die Lagekarte nur zum Ansehen",
    size: { w: 6, h: 5 },
    min: { w: 3, h: 3 },
    defaults: { view: null, areas: true, overlays: true },
  },
};

export const isWidgetKind = (value: unknown): value is WidgetKind =>
  (WIDGET_KINDS as readonly unknown[]).includes(value);

/** Der Aufbau des Dashboards „Standard“ (Spezifikation 23, Etappe 1). */
export const STANDARD_LAYOUT: DashboardLayout = {
  widgets: [
    widget("fahrzeuge-1", "fahrzeuge", 0, 0, 8, 6),
    widget("statusuebersicht-1", "statusuebersicht", 8, 0, 4, 2),
    widget("patienten-1", "patienten", 8, 2, 4, 2),
    widget("uhr-1", "uhr", 8, 4, 4, 2),
    widget("einsaetze-1", "einsaetze", 0, 6, 6, 4),
    widget("etb-1", "etb", 6, 6, 6, 4),
  ],
};

function widget(
  id: string,
  kind: WidgetKind,
  x: number,
  y: number,
  w: number,
  h: number,
): Widget {
  return {
    id,
    kind,
    x,
    y,
    w,
    h,
    settings: structuredClone(WIDGET_INFO[kind].defaults),
  } as Widget;
}

// ── Raster-Logik ──────────────────────────────────────────────────────────

const overlaps = (a: WidgetBase, b: WidgetBase) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Die Zeile unter dem untersten Baustein. */
export const bottomOf = (widgets: readonly WidgetBase[]) =>
  widgets.reduce((max, w) => Math.max(max, w.y + w.h), 0);

/**
 * Schiebt jeden Baustein so weit nach oben, wie es ohne Überlappen geht, und
 * löst Überlappungen nach unten auf. Wer zuerst kommt (nach Zeile, dann
 * Spalte), bleibt; `pinned` bleibt in jedem Fall, wo er ist (der gerade
 * gezogene Baustein), die anderen weichen ihm aus.
 */
export function compact<T extends WidgetBase>(
  widgets: readonly T[],
  pinned?: string,
): T[] {
  const order = [...widgets].sort((a, b) =>
    a.id === pinned
      ? -1
      : b.id === pinned
        ? 1
        : a.y - b.y || a.x - b.x || a.id.localeCompare(b.id),
  );
  const placed: T[] = [];
  for (const widget of order) {
    const next = { ...widget };
    if (widget.id !== pinned) {
      next.y = 0;
      while (placed.some((p) => overlaps(p, next))) next.y += 1;
    }
    placed.push(next);
  }
  const byId = new Map(placed.map((w) => [w.id, w]));
  return widgets.map((w) => byId.get(w.id) as T);
}

/** Erst weichen die anderen dem Baustein `id` aus, dann rutscht alles nach oben. */
const settle = <T extends WidgetBase>(widgets: readonly T[], id: string) =>
  compact(compact(widgets, id));

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** Legt einen Baustein an eine neue Stelle; die anderen rutschen nach. */
export function moveWidget<T extends WidgetBase>(
  widgets: readonly T[],
  id: string,
  x: number,
  y: number,
): T[] {
  return settle(
    widgets.map((w) =>
      w.id === id
        ? {
            ...w,
            x: clamp(Math.round(x), 0, GRID_COLUMNS - w.w),
            y: clamp(Math.round(y), 0, MAX_ROWS - w.h),
          }
        : w,
    ),
    id,
  );
}

/** Ändert die Größe eines Bausteins, nicht kleiner als seine Art erlaubt. */
export function resizeWidget(
  widgets: readonly Widget[],
  id: string,
  w: number,
  h: number,
): Widget[] {
  return settle(
    widgets.map((widget) => {
      if (widget.id !== id) return widget;
      const min = WIDGET_INFO[widget.kind].min;
      return {
        ...widget,
        w: clamp(Math.round(w), min.w, GRID_COLUMNS - widget.x),
        h: clamp(Math.round(h), min.h, MAX_ROW_SPAN),
      };
    }),
    id,
  );
}

/** Hängt einen neuen Baustein unten an, links beginnend. */
export function addWidget(
  widgets: readonly Widget[],
  kind: WidgetKind,
): Widget[] {
  if (widgets.length >= MAX_WIDGETS) return [...widgets];
  let n = 1;
  while (widgets.some((w) => w.id === `${kind}-${n}`)) n += 1;
  const { w, h } = WIDGET_INFO[kind].size;
  return [...widgets, widget(`${kind}-${n}`, kind, 0, bottomOf(widgets), w, h)];
}

export function removeWidget(widgets: readonly Widget[], id: string): Widget[] {
  return compact(widgets.filter((w) => w.id !== id));
}

export function updateSettings<K extends WidgetKind>(
  widgets: readonly Widget[],
  id: string,
  settings: SettingsOf[K],
): Widget[] {
  return widgets.map((w) => (w.id === id ? ({ ...w, settings } as Widget) : w));
}

/** Die Bausteine in Lesereihenfolge (Zeile, dann Spalte): so stehen sie am Handy untereinander. */
export const readingOrder = <T extends WidgetBase>(widgets: readonly T[]) =>
  [...widgets].sort((a, b) => a.y - b.y || a.x - b.x);

// ── Schemaprüfung ─────────────────────────────────────────────────────────

/** Was ein Server beim Speichern eines ungültigen Aufbaus meldet. */
export const INVALID_LAYOUT = "Ungültiger Aufbau des Dashboards.";

class LayoutError extends Error {
  constructor() {
    super(INVALID_LAYOUT);
  }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const int = (v: unknown, min: number, max: number): number => {
  if (!Number.isSafeInteger(v) || (v as number) < min || (v as number) > max) {
    throw new LayoutError();
  }
  return v as number;
};

const oneOf = <T extends string>(v: unknown, values: readonly T[]): T => {
  if (!(values as readonly unknown[]).includes(v)) throw new LayoutError();
  return v as T;
};

const shortText = (v: unknown): string => {
  if (typeof v !== "string" || v.length > 100) throw new LayoutError();
  return v.trim();
};

const states = (v: unknown): FmsStatus[] => {
  if (!Array.isArray(v) || v.length > FMS_STATES.length) {
    throw new LayoutError();
  }
  const list = v.map((s) => oneOf(s, FMS_STATES as unknown as string[]));
  return [...new Set(list)] as unknown as FmsStatus[];
};

const flag = (v: unknown): boolean => {
  if (typeof v !== "boolean") throw new LayoutError();
  return v;
};

const coordinate = (v: unknown, limit: number): number => {
  if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > limit) {
    throw new LayoutError();
  }
  return v;
};

const mapView = (v: unknown): MapView | null => {
  if (v === null) return null;
  if (!isObject(v)) throw new LayoutError();
  return {
    lat: coordinate(v.lat, 90),
    lng: coordinate(v.lng, 180),
    zoom: int(v.zoom, 0, MAX_TILE_ZOOM),
  };
};

/** Prüft die Einstellungen einer Art; fehlende Werte kommen aus den Vorgaben. */
function parseSettings(kind: WidgetKind, raw: unknown): Widget["settings"] {
  if (raw !== undefined && !isObject(raw)) throw new LayoutError();
  const s = { ...WIDGET_INFO[kind].defaults, ...(raw ?? {}) } as Record<
    string,
    unknown
  >;
  switch (kind) {
    case "fahrzeuge":
      return {
        show: oneOf(s.show, ["alle", "pool", "einsatz"] as const),
        states: states(s.states),
        organizationalUnit: shortText(s.organizationalUnit),
        vehicleType: shortText(s.vehicleType),
        sort: oneOf(s.sort, ["status", "funkrufname"] as const),
        size: oneOf(s.size, ["klein", "normal", "gross"] as const),
      };
    case "statusuebersicht":
      return { states: states(s.states) };
    case "einsaetze":
      return {
        closedHours: int(s.closedHours, 0, 72),
        section: shortText(s.section),
      };
    case "staerke":
      return { stations: flag(s.stations) };
    case "etb":
      return {
        count: int(s.count, 1, 100),
        show: oneOf(s.show, ["alle", "manuell", "funk"] as const),
      };
    case "uhs":
      return { station: shortText(s.station) };
    case "bereitstellung":
      return { room: shortText(s.room) };
    case "notiz":
      return { size: oneOf(s.size, ["klein", "normal", "gross"] as const) };
    case "lagekarte":
      return {
        view: mapView(s.view),
        areas: flag(s.areas),
        overlays: flag(s.overlays),
      };
    case "patienten":
    case "uhr":
      return {};
  }
}

/**
 * Prüft einen Aufbau, wie ihn ein Browser schickt, und gibt ihn bereinigt
 * zurück (nur bekannte Felder, Überlappungen aufgelöst); wirft mit
 * {@link INVALID_LAYOUT}, wenn etwas nicht stimmt.
 */
export function parseLayout(value: unknown): DashboardLayout {
  if (!isObject(value) || !Array.isArray(value.widgets)) {
    throw new LayoutError();
  }
  if (value.widgets.length > MAX_WIDGETS) throw new LayoutError();
  const ids = new Set<string>();
  const widgets = value.widgets.map((raw): Widget => {
    if (!isObject(raw)) throw new LayoutError();
    const kind = oneOf(raw.kind, WIDGET_KINDS);
    if (typeof raw.id !== "string" || !/^[a-z0-9-]{1,40}$/.test(raw.id)) {
      throw new LayoutError();
    }
    if (ids.has(raw.id)) throw new LayoutError();
    ids.add(raw.id);
    const w = int(raw.w, 1, GRID_COLUMNS);
    const h = int(raw.h, 1, MAX_ROW_SPAN);
    const x = int(raw.x, 0, GRID_COLUMNS - w);
    const y = int(raw.y, 0, MAX_ROWS - h);
    return {
      id: raw.id,
      kind,
      x,
      y,
      w,
      h,
      settings: parseSettings(kind, raw.settings),
    } as Widget;
  });
  return { widgets: compact(widgets) };
}
