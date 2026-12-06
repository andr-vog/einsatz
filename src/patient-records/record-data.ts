import type {
  Closure,
  RecordAccess,
  RecordDetail,
  RecordStatus,
  RecordSummary,
} from "@/server/patient-records/records";
import { PROTOCOL_KIND_LABELS, type ProtocolKind } from "./field-catalog";
import { keyLabel, type RecordValues } from "./record-values";
import type { TemplateContent, TemplateSnapshot } from "./template";

/**
 * Ein Protokoll, wie es an den Client geht: Zeiten als ISO-Text, der Verlauf
 * mit Beschriftung. Nur was der Betrachter lesen darf (siehe `readRecord`).
 */
export interface RecordData {
  id: string;
  number: number;
  kind: ProtocolKind;
  kindLabel: string;
  status: RecordStatus;
  closure: Closure | null;
  holder: string;
  lateEntry: boolean;
  createdAt: string;
  createdBy: string;
  closedAt: string | null;
  closedBy: string | null;
  templateVersion: number;
  content: TemplateContent;
  snapshot: TemplateSnapshot;
  incident: { id: string; number: number; title: string } | null;
  values: RecordValues;
  versions: Record<string, string>;
  history: {
    key: string;
    label: string;
    value: unknown;
    changedAt: string;
    changedBy: string;
  }[];
  holders: { holder: string; since: string; until: string | null }[];
  /** In welchen UHS-Bereichen es lag. */
  placements: { section: string; since: string; until: string | null }[];
  addenda: { text: string; createdAt: string; createdBy: string }[];
  access: RecordAccess;
  confidentialHidden: boolean;
}

export function toRecordData(detail: RecordDetail): RecordData {
  const content = detail.template.content;
  return {
    id: detail.id,
    number: detail.number,
    kind: detail.kind,
    kindLabel: PROTOCOL_KIND_LABELS[detail.kind],
    status: detail.status,
    closure: detail.closure,
    holder: detail.holder,
    lateEntry: detail.lateEntry,
    createdAt: detail.createdAt.toISOString(),
    createdBy: detail.createdBy,
    closedAt: detail.closedAt?.toISOString() ?? null,
    closedBy: detail.closedBy,
    templateVersion: detail.template.version,
    content,
    snapshot: detail.template.snapshot,
    incident: detail.incident,
    values: detail.values,
    versions: detail.versions,
    history: detail.history.map((c) => ({
      key: c.key,
      label: keyLabel(content, c.key),
      value: c.value,
      changedAt: c.changedAt.toISOString(),
      changedBy: c.changedBy,
    })),
    holders: detail.holders.map((h) => ({
      holder: h.holder,
      since: h.since.toISOString(),
      until: h.until?.toISOString() ?? null,
    })),
    placements: detail.placements.map((p) => ({
      section: p.section,
      since: p.since.toISOString(),
      until: p.until?.toISOString() ?? null,
    })),
    addenda: detail.addenda.map((a) => ({
      text: a.text,
      createdAt: a.createdAt.toISOString(),
      createdBy: a.createdBy,
    })),
    access: detail.access,
    confidentialHidden: detail.confidentialHidden,
  };
}

/** Ein Protokoll in einer Liste, wie es an den Client geht. */
export interface RecordListItem {
  number: number;
  kind: ProtocolKind;
  kindLabel: string;
  status: RecordStatus;
  closure: Closure | null;
  holder: string;
  lateEntry: boolean;
  createdAt: string;
  closedAt: string | null;
}

export const toRecordListItem = (summary: RecordSummary): RecordListItem => ({
  number: summary.number,
  kind: summary.kind,
  kindLabel: PROTOCOL_KIND_LABELS[summary.kind],
  status: summary.status,
  closure: summary.closure,
  holder: summary.holder,
  lateEntry: summary.lateEntry,
  createdAt: summary.createdAt.toISOString(),
  closedAt: summary.closedAt?.toISOString() ?? null,
});
