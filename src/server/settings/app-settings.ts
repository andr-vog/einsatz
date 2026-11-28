import type { Queryable } from "@/server/db/db";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";

/** Die Einstellungen der Anwendung; vorerst nur „2FA für alle“ (Backlog 02). */
export interface AppSettings {
  twoFactorForAll: boolean;
}

export async function readAppSettings(db: Queryable): Promise<AppSettings> {
  const { rows } = await db.query<{ two_factor_for_all: boolean }>(
    "SELECT two_factor_for_all FROM app_settings",
  );
  return { twoFactorForAll: rows[0]?.two_factor_for_all ?? false };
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
