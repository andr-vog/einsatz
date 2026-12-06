"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { currentSessionToken, requireRight } from "@/server/auth/current-user";
import { sessionHasSecondFactor } from "@/server/auth/sessions";
import { getDb } from "@/server/db/pg";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { requestUpdate, requestUpdateCheck } from "@/server/update/app-update";
import { ValidationError } from "@/server/validation";

/** Bittet den Update-Dienst, auf `main` nach einer neuen Version zu sehen. */
export async function checkForUpdateAction(): Promise<ActionResult> {
  await requireRight("einstellungen-ändern");
  try {
    await requestUpdateCheck();
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  revalidatePath("/admin/aktualisierung");
  return {};
}

const SECOND_FACTOR_NEEDED =
  "Aktualisieren nur nach Anmeldung mit zweitem Faktor. Bitte ab- und neu anmelden.";

/**
 * Beauftragt das Update auf `commit`, den neuesten Stand von `main`. Nur ein
 * Admin, dessen Sitzung mit zweitem Faktor entstand: Das Update startet die
 * App neu und unterbricht alle, die gerade arbeiten.
 */
export async function startUpdateAction(commit: string): Promise<ActionResult> {
  const admin = await requireRight("einstellungen-ändern");
  const db = getDb();
  const token = await currentSessionToken();
  if (!token || !(await sessionHasSecondFactor(db, token))) {
    return { error: SECOND_FACTOR_NEEDED };
  }
  try {
    await requestUpdate(commit);
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  await appendSystemLogEntry(db, {
    kind: "aktualisierung-angefordert",
    actor: admin.username,
    text: `Update auf ${commit.slice(0, 7)} beauftragt`,
  });
  revalidatePath("/admin/aktualisierung");
  return {};
}
