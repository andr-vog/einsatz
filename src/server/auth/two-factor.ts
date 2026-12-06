import type { Queryable } from "@/server/db/db";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import { readAppSettings } from "@/server/settings/app-settings";
import type { Role } from "./users";

/** Rollen, für die der zweite Faktor immer Pflicht ist. */
const ALWAYS_REQUIRED: readonly Role[] = ["admin", "fuehrung"];

/**
 * Ob sich diese Rolle nur mit zweitem Faktor anmelden darf: Admin und
 * Führung immer, alle anderen, wenn „2FA für alle“ eingeschaltet ist. Mit
 * Patientenprotokoll jede Rolle (Spezifikation 20, Entscheidung 18): Auch
 * Mitarbeit kann im ELW mitlesen oder in einer UHS schreiben. Helfer nie
 * (Spezifikation 24): Ihnen reicht das Passwort; was einen zweiten Faktor
 * braucht, verlangt ihn erst, wenn es soweit ist.
 */
export async function twoFactorRequired(
  db: Queryable,
  role: Role,
): Promise<boolean> {
  if (role === "helfer") return false;
  if (ALWAYS_REQUIRED.includes(role) || patientRecordsEnabled()) return true;
  return (await readAppSettings(db)).twoFactorForAll;
}
