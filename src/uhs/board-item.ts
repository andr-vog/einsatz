import { PROTOCOL_KIND_LABELS } from "@/patient-records/field-catalog";
import type { Announcement } from "@/server/patient-records/announcements";
import type { BoardRecord } from "@/server/patient-records/placements";
import type { AnnouncedItem, BoardItem } from "./UhsBoard";

/** Ein Patient der Tafel, wie er an den Client geht: Zeiten als ISO-Text. */
export const toBoardItem = (record: BoardRecord): BoardItem => ({
  id: record.id,
  number: record.number,
  kindLabel: PROTOCOL_KIND_LABELS[record.kind],
  inUhsSince: record.inUhsSince.toISOString(),
  inSectionSince: record.inSectionSince?.toISOString() ?? null,
  sectionId: record.sectionId,
});

/** Ein angekündigter Patient der Tafel: Nummer, Art, wer meldet, Zeiten. */
export const toAnnouncedItem = (a: Announcement): AnnouncedItem => ({
  id: a.recordId,
  number: a.number,
  kindLabel: PROTOCOL_KIND_LABELS[a.kind],
  source: a.source,
  announcedAt: a.announcedAt.toISOString(),
  expectedAt: a.expectedAt?.toISOString() ?? null,
});
