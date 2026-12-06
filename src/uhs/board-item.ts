import { PROTOCOL_KIND_LABELS } from "@/patient-records/field-catalog";
import type { BoardRecord } from "@/server/patient-records/placements";
import type { BoardItem } from "./UhsBoard";

/** Ein Patient der Tafel, wie er an den Client geht: Zeiten als ISO-Text. */
export const toBoardItem = (record: BoardRecord): BoardItem => ({
  id: record.id,
  number: record.number,
  kindLabel: PROTOCOL_KIND_LABELS[record.kind],
  inUhsSince: record.inUhsSince.toISOString(),
  inSectionSince: record.inSectionSince?.toISOString() ?? null,
  sectionId: record.sectionId,
});
