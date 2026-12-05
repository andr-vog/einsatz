import { PROTOCOL_KINDS, type ProtocolKind } from "./field-catalog";
import type { TemplateContent, TemplateCustomItem } from "./template";

/**
 * Die Konfiguration des Patientenprotokolls je Rahmeneinsatz (Spezifikation
 * 20, Andreas 05.12.2026): einzelne Protokollarten abschalten und eigene
 * Felder ergänzen, z. B. „Läufernummer“ bei einem Lauf. Ein Protokoll hält
 * die Ergänzungen fest, mit denen es angelegt wurde.
 */

/** Ein eigenes Feld des Rahmeneinsatzes mit den Protokollarten, in denen es erscheint. */
export interface FrameExtraField extends TemplateCustomItem {
  kinds: ProtocolKind[];
}

export interface FramePatientSettings {
  disabledKinds: ProtocolKind[];
  extraFields: FrameExtraField[];
}

/** Ohne Konfiguration: alle Protokollarten, keine Ergänzungen. */
export const DEFAULT_FRAME_PATIENT_SETTINGS: FramePatientSettings = {
  disabledKinds: [],
  extraFields: [],
};

/** Der Abschnitt, in dem die Ergänzungen vorn im Protokoll stehen. */
export const EXTRA_SECTION = {
  id: "rahmeneinsatz",
  title: "Angaben zum Rahmeneinsatz",
} as const;

/** Die Protokollarten, die der Rahmeneinsatz anbietet, in fester Reihenfolge. */
export function offeredKinds(settings: FramePatientSettings): ProtocolKind[] {
  return PROTOCOL_KINDS.filter((k) => !settings.disabledKinds.includes(k));
}

/** Die Ergänzungen für ein neues Protokoll dieser Art, ohne die Arten. */
export function extraFieldsFor(
  settings: FramePatientSettings,
  kind: ProtocolKind,
): TemplateCustomItem[] {
  return settings.extraFields
    .filter((f) => f.kinds.includes(kind))
    .map(({ kinds: _kinds, ...item }) => item);
}

/**
 * Der Inhalt, mit dem ein Protokoll erfasst und angezeigt wird: die Fassung
 * der Vorlage, davor die Ergänzungen in einem eigenen Abschnitt. Eine
 * Ergänzung, deren Kennung die Vorlage schon hat, entfällt.
 */
export function withExtraFields(
  content: TemplateContent,
  extra: TemplateCustomItem[],
): TemplateContent {
  const taken = new Set(
    content.sections.flatMap((s) =>
      s.items.map((i) => (i.kind === "custom" ? i.id : i.key)),
    ),
  );
  const items = extra.filter((i) => !taken.has(i.id));
  if (items.length === 0) return content;
  return {
    sections: [{ ...EXTRA_SECTION, items }, ...content.sections],
  };
}
