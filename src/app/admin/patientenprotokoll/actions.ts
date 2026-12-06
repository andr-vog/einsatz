"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import type {
  DeclarationText,
  ProtocolKind,
} from "@/patient-records/field-catalog";
import type {
  PatientStatistics,
  TemplateContent,
} from "@/patient-records/template";
import { requireRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import {
  discardPatientRecordTemplateDraft,
  publishPatientRecordTemplate,
  savePatientRecordTemplateDraft,
  savePatientRecordText,
  setPatientOrganization,
  setPatientStatistics,
} from "@/server/patient-records/templates";
import { saveUhsSectionTemplates } from "@/server/uhs/uhs-sections";
import { ValidationError } from "@/server/validation";

/**
 * Pflege der Protokollvorlagen und ihrer Einstellungen (Spezifikation 20),
 * nur für Admins wie die übrigen Einstellungen.
 */

async function asAdmin(
  change: (actor: string) => Promise<unknown>,
): Promise<ActionResult> {
  const admin = await requireRight("einstellungen-ändern");
  try {
    await change(admin.username);
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  revalidatePath("/admin/patientenprotokoll", "layout");
  return {};
}

export async function saveTemplateDraftAction(
  kind: ProtocolKind,
  draft: TemplateContent,
): Promise<ActionResult> {
  return asAdmin((actor) =>
    savePatientRecordTemplateDraft(getDb(), kind, draft, actor),
  );
}

export async function publishTemplateAction(
  kind: ProtocolKind,
): Promise<ActionResult> {
  return asAdmin((actor) => publishPatientRecordTemplate(getDb(), kind, actor));
}

export async function discardTemplateDraftAction(
  kind: ProtocolKind,
): Promise<ActionResult> {
  return asAdmin((actor) =>
    discardPatientRecordTemplateDraft(getDb(), kind, actor),
  );
}

export async function setPatientOrganizationAction(
  name: string,
): Promise<ActionResult> {
  return asAdmin((actor) => setPatientOrganization(getDb(), name, actor));
}

export async function savePatientRecordTextAction(
  kind: DeclarationText,
  body: string,
): Promise<ActionResult> {
  return asAdmin((actor) => savePatientRecordText(getDb(), kind, body, actor));
}

export async function setPatientStatisticsAction(
  statistics: PatientStatistics,
): Promise<ActionResult> {
  return asAdmin((actor) => setPatientStatistics(getDb(), statistics, actor));
}

/** Ersetzt die Standardvorlage der UHS-Bereiche (Spezifikation 22). */
export async function saveUhsSectionTemplatesAction(
  sections: unknown,
): Promise<ActionResult> {
  return asAdmin((actor) =>
    saveUhsSectionTemplates(getDb(), { sections, actor }),
  );
}
