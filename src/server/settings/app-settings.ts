import type { MapView } from "@/map/view";
import type { Queryable } from "@/server/db/db";
import { assertMapView } from "@/server/frame-operations/frame-operations";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";

/** Die Einstellungen der Anwendung. */
export interface AppSettings {
  twoFactorForAll: boolean;
  /** Der Standardausschnitt der Organisation; `null`, solange keiner gesetzt ist. */
  defaultView: MapView | null;
}

export async function readAppSettings(db: Queryable): Promise<AppSettings> {
  const { rows } = await db.query<{
    two_factor_for_all: boolean;
    default_view: MapView | null;
  }>("SELECT two_factor_for_all, default_view FROM app_settings");
  return {
    twoFactorForAll: rows[0]?.two_factor_for_all ?? false,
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
 * Schaltet „2FA für alle“ um und hält jede Änderung im Systemprotokoll fest.
 * Laufende Sitzungen bleiben; die Pflicht greift ab der nächsten Anmeldung.
 */
export async function setTwoFactorForAll(
  db: Queryable,
  value: boolean,
  actor: string,
): Promise<void> {
  if (typeof value !== "boolean") {
    throw new ValidationError(
      "„Zwei-Faktor-Anmeldung für alle Rollen“ muss ja oder nein sein.",
    );
  }
  const { rows } = await db.query(
    `UPDATE app_settings SET two_factor_for_all = $1
      WHERE two_factor_for_all <> $1 RETURNING 1`,
    [value],
  );
  if (rows.length === 0) return;
  await appendSystemLogEntry(db, {
    kind: "einstellung-geändert",
    actor,
    text: `Einstellung „Zwei-Faktor-Anmeldung für alle Rollen“ ${value ? "eingeschaltet" : "ausgeschaltet"}`,
  });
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
