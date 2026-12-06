"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { currentSessionToken, requireRight } from "@/server/auth/current-user";
import { sessionHasSecondFactor } from "@/server/auth/sessions";
import { getDb } from "@/server/db/pg";
import { setTwoFactorForAll } from "@/server/settings/app-settings";
import {
  clearServiceKey,
  type ServiceKeyName,
  setServiceKey,
} from "@/server/settings/service-keys";
import { startTraccar, stopTraccar } from "@/server/traccar/traccar";
import { ValidationError } from "@/server/validation";

export async function setTwoFactorForAllAction(
  value: boolean,
): Promise<ActionResult> {
  const admin = await requireRight("einstellungen-ändern");
  try {
    await setTwoFactorForAll(getDb(), value, admin.username);
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  revalidatePath("/admin/einstellungen");
  return {};
}

const SECOND_FACTOR_NEEDED =
  "Schlüssel ändern nur nach Anmeldung mit zweitem Faktor. Bitte ab- und neu anmelden.";

/**
 * Schlüssel für externe Dienste ändert nur ein Admin, dessen Sitzung mit
 * zweitem Faktor entstand: Ein Passwort allein soll nicht reichen, um etwa
 * die Positionen aus Traccar umzuleiten.
 */
async function changeServiceKey(
  name: ServiceKeyName,
  change: (actor: string) => Promise<void>,
): Promise<ActionResult> {
  const admin = await requireRight("einstellungen-ändern");
  const token = await currentSessionToken();
  if (!token || !(await sessionHasSecondFactor(getDb(), token))) {
    return { error: SECOND_FACTOR_NEEDED };
  }
  try {
    await change(admin.username);
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  // Traccar hält eine Verbindung mit den alten Zugangsdaten; neu aufbauen.
  if (name.startsWith("TRACCAR_")) {
    stopTraccar();
    startTraccar();
  }
  revalidatePath("/admin/einstellungen");
  return {};
}

export async function setServiceKeyAction(
  name: ServiceKeyName,
  value: string,
): Promise<ActionResult> {
  return changeServiceKey(name, (actor) =>
    setServiceKey(getDb(), name, value, actor),
  );
}

export async function clearServiceKeyAction(
  name: ServiceKeyName,
): Promise<ActionResult> {
  return changeServiceKey(name, (actor) =>
    clearServiceKey(getDb(), name, actor),
  );
}
