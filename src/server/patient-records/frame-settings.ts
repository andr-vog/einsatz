import {
  isProtocolKind,
  PROTOCOL_KIND_LABELS,
  PROTOCOL_KINDS,
  type ProtocolKind,
} from "@/patient-records/field-catalog";
import {
  DEFAULT_FRAME_PATIENT_SETTINGS,
  type FrameExtraField,
  type FramePatientSettings,
  offeredKinds,
} from "@/patient-records/frame-settings";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { lockOpenFrameOperation } from "@/server/frame-operations/frame-operations";
import { assertUuid, ValidationError } from "@/server/validation";
import { customItem, isRecord } from "./template-content";

/**
 * Konfiguration des Patientenprotokolls je Rahmeneinsatz (Spezifikation 20):
 * abgeschaltete Protokollarten und eigene Felder. Gilt für Protokolle, die
 * danach angelegt werden; ein Protokoll hält seine Ergänzungen fest.
 */

export const EXTRA_FIELDS_MAX = 20;

export const ALL_KINDS_DISABLED =
  "Mindestens eine Protokollart muss angeboten bleiben.";

/** Liest die Konfiguration; ohne Zeile alle Protokollarten, keine Ergänzungen. */
export async function readFramePatientSettings(
  db: Queryable,
  frameOperationId: string,
): Promise<FramePatientSettings> {
  assertUuid(frameOperationId);
  const { rows } = await db.query<{
    disabled_kinds: ProtocolKind[];
    extra_fields: FrameExtraField[];
  }>(
    `SELECT disabled_kinds, extra_fields FROM frame_operation_patient_settings
      WHERE frame_operation_id = $1`,
    [frameOperationId],
  );
  if (!rows[0]) return DEFAULT_FRAME_PATIENT_SETTINGS;
  return {
    disabledKinds: rows[0].disabled_kinds,
    extraFields: rows[0].extra_fields,
  };
}

/**
 * Prüft eine Konfiguration aus der Oberfläche und gibt sie bereinigt zurück.
 * Wirft {@link ValidationError} mit einer Meldung für die Führung.
 */
export function assertFramePatientSettings(raw: unknown): FramePatientSettings {
  if (
    !isRecord(raw) ||
    !Array.isArray(raw.disabledKinds) ||
    !Array.isArray(raw.extraFields)
  ) {
    throw new ValidationError("Ungültige Konfiguration.");
  }
  if (!raw.disabledKinds.every(isProtocolKind)) {
    throw new ValidationError("Unbekannte Protokollart.");
  }
  const disabledKinds = PROTOCOL_KINDS.filter((k) =>
    (raw.disabledKinds as unknown[]).includes(k),
  );
  if (disabledKinds.length === PROTOCOL_KINDS.length) {
    throw new ValidationError(ALL_KINDS_DISABLED);
  }
  if (raw.extraFields.length > EXTRA_FIELDS_MAX) {
    throw new ValidationError(`Höchstens ${EXTRA_FIELDS_MAX} ergänzte Felder.`);
  }
  const used = new Set<string>();
  const extraFields = raw.extraFields.map((entry): FrameExtraField => {
    if (!isRecord(entry) || entry.kind !== "custom") {
      throw new ValidationError("Ungültiges Feld.");
    }
    const item = customItem(entry, used);
    if (!Array.isArray(entry.kinds) || !entry.kinds.every(isProtocolKind)) {
      throw new ValidationError(
        `Feld „${item.label}“: Unbekannte Protokollart.`,
      );
    }
    const kinds = PROTOCOL_KINDS.filter((k) =>
      (entry.kinds as unknown[]).includes(k),
    );
    if (kinds.length === 0) {
      throw new ValidationError(
        `Feld „${item.label}“: Bitte mindestens eine Protokollart wählen.`,
      );
    }
    return { ...item, kinds };
  });
  return { disabledKinds, extraFields };
}

const describeSettings = (settings: FramePatientSettings) => {
  const kinds = offeredKinds(settings)
    .map((k) => PROTOCOL_KIND_LABELS[k])
    .join(", ");
  const fields = settings.extraFields.map((f) => `„${f.label}“`).join(", ");
  return `Patientenprotokoll eingestellt: angeboten ${kinds}; ergänzte Felder: ${fields || "keine"}`;
};

/**
 * Speichert die Konfiguration eines offenen Rahmeneinsatzes und schreibt sie
 * ins technische Einsatzprotokoll. Offene Protokolle bleiben, wie sie sind.
 */
export async function saveFramePatientSettings(
  db: Db,
  input: { frameOperationId: string; settings: unknown; actor: string },
): Promise<FramePatientSettings> {
  assertUuid(input.frameOperationId);
  const settings = assertFramePatientSettings(input.settings);
  await db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, input.frameOperationId);
    await tx.query(
      `INSERT INTO frame_operation_patient_settings
         (frame_operation_id, disabled_kinds, extra_fields, updated_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (frame_operation_id) DO UPDATE
         SET disabled_kinds = EXCLUDED.disabled_kinds,
             extra_fields = EXCLUDED.extra_fields,
             updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [
        input.frameOperationId,
        settings.disabledKinds,
        JSON.stringify(settings.extraFields),
        input.actor,
      ],
    );
    await appendLogEntry(tx, {
      frameOperationId: input.frameOperationId,
      kind: "patientenprotokoll-konfiguriert",
      actor: input.actor,
      text: describeSettings(settings),
    });
  });
  return settings;
}
