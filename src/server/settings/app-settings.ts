import type { MapView } from "@/map/view";
import type { Queryable } from "@/server/db/db";
import { assertMapView } from "@/server/frame-operations/frame-operations";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";

/** Die Einstellungen der Anwendung. */
export interface AppSettings {
  /** Der Standardausschnitt der Organisation; `null`, solange keiner gesetzt ist. */
  defaultView: MapView | null;
}

export async function readAppSettings(db: Queryable): Promise<AppSettings> {
  const { rows } = await db.query<{
    default_view: MapView | null;
  }>("SELECT default_view FROM app_settings");
  return {
    defaultView: rows[0]?.default_view ?? null,
  };
}

/** Der Standardausschnitt der Organisation; `null`, solange keiner gesetzt ist. */
export async function readOrganizationDefaultView(
  db: Queryable,
): Promise<MapView | null> {
  return (await readAppSettings(db)).defaultView;
}

/**
 * Setzt den Standardausschnitt der Organisation und hält jede Änderung im
 * Systemprotokoll fest. Neue Rahmeneinsätze übernehmen ihn; bestehende
 * behalten ihren eigenen.
 */
export async function setOrganizationDefaultView(
  db: Queryable,
  view: MapView,
  actor: string,
): Promise<void> {
  assertMapView(view);
  const { lat, lng, zoom } = view;
  const { rows } = await db.query(
    `UPDATE app_settings SET default_view = $1::jsonb
      WHERE default_view IS DISTINCT FROM $1::jsonb RETURNING 1`,
    [JSON.stringify({ lat, lng, zoom })],
  );
  if (rows.length === 0) return;
  await appendSystemLogEntry(db, {
    kind: "einstellung-geändert",
    actor,
    text: `Einstellung „Standardausschnitt“ auf ${lat.toFixed(5)}, ${lng.toFixed(5)}, Zoom ${zoom} gesetzt`,
  });
}
