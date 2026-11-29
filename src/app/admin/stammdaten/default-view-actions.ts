"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import type { MapView } from "@/map/view";
import { requireRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { setOrganizationDefaultView } from "@/server/settings/app-settings";
import { ValidationError } from "@/server/validation";

/** Setzt den Standardausschnitt der Organisation; nur für Admins. */
export async function setOrganizationDefaultViewAction(
  view: MapView,
): Promise<ActionResult> {
  const admin = await requireRight("einstellungen-ändern");
  try {
    await setOrganizationDefaultView(getDb(), view, admin.username);
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  revalidatePath("/admin/stammdaten");
  return {};
}
