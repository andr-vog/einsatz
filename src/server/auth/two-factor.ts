import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import type { Role } from "./users";

/** Rollen, für die der zweite Faktor immer Pflicht ist. */
const ALWAYS_REQUIRED: readonly Role[] = ["admin", "fuehrung"];

/**
 * Ob sich diese Rolle nur mit zweitem Faktor anmelden darf: Admin und
 * Führung immer, Funktionskonten mit Patientenprotokoll (Spezifikation 20,
 * Entscheidung 18). Helfer nie (Spezifikation 24): Ihnen reicht das Passwort;
 * was einen zweiten Faktor braucht, verlangt ihn erst, wenn es soweit ist
 * (Schritt nach oben).
 */
export function twoFactorRequired(role: Role): boolean {
  if (role === "helfer") return false;
  return ALWAYS_REQUIRED.includes(role) || patientRecordsEnabled();
}
