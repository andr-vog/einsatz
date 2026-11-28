import type { Queryable } from "@/server/db/db";
import { readAppSettings } from "@/server/settings/app-settings";
import type { Role } from "./users";

/** Rollen, für die der zweite Faktor immer Pflicht ist. */
const ALWAYS_REQUIRED: readonly Role[] = ["admin", "fuehrung"];

/**
 * Ob sich diese Rolle nur mit zweitem Faktor anmelden darf: Admin und
 * Führung immer, alle anderen, wenn „2FA für alle“ eingeschaltet ist.
 */
export async function twoFactorRequired(
  db: Queryable,
  role: Role,
): Promise<boolean> {
  if (ALWAYS_REQUIRED.includes(role)) return true;
  return (await readAppSettings(db)).twoFactorForAll;
}
