import { randomUUID } from "node:crypto";
import type { Queryable } from "@/server/db/db";
import { assertUuid } from "@/server/validation";

/** Welches technische Ereignis ein Eintrag festhält. */
export type FrameOperationLogKind =
  | "traccar-zugeordnet"
  | "traccar-gelöst"
  | "traccar-veraltet"
  | "traccar-live"
  | "mitarbeit-zugewiesen"
  | "mitarbeit-entzogen"
  | "fahrzeug-eingesetzt"
  | "fahrzeug-herausgelöst"
  | "fahrzeugstatus"
  | "sprechwunsch"
  | "sprechwunsch-quittiert"
  | "besatzung-geändert"
  | "fahrzeug-verknüpft"
  | "fahrzeug-verknüpfung-gelöst"
  | "einsatz-eröffnet"
  | "einsatz-geändert"
  | "einsatz-abgeschlossen"
  | "einsatz-wieder-geöffnet"
  | "fahrzeug-zugewiesen"
  | "fahrzeug-zurück-im-pool"
  | "fahrzeug-angenommen"
  | "fahrzeug-abgegangen"
  | "stelle-verknüpft"
  | "stelle-verknüpfung-gelöst"
  | "ansichtslink-erzeugt"
  | "ansichtslink-widerrufen"
  | "raumcode-erzeugt"
  | "raumgerät-angemeldet"
  | "raumgeräte-abgemeldet"
  | "uhs-code-erzeugt"
  | "helfercode-erzeugt"
  | "patientengerät-angemeldet"
  | "patientengerät-abgemeldet"
  | "patientenprotokoll-angelegt"
  | "patientenprotokoll-übergeben"
  | "patientenprotokoll-abgeschlossen"
  | "patientenprotokolle-abgelegt"
  | "patientenablage-fehlgeschlagen"
  | "patientenprotokolle-gelöscht"
  | "patientenprotokoll-konfiguriert"
  | "als-übung-gekennzeichnet"
  | "uhs-bereich-angelegt"
  | "uhs-bereich-geändert"
  | "uhs-bereich-stillgelegt"
  | "notiz-geändert"
  | "registrierungscode-erzeugt"
  | "registrierungscode-widerrufen"
  | "helfer-registriert"
  | "helfer-anwesend"
  | "registrierung-bestätigt"
  | "registrierung-abgelehnt"
  | "helfer-eingeteilt"
  | "einteilung-beendet"
  | "anwesenheit-beendet"
  | "besatzung-aus-einteilung"
  | "abschnitt-angelegt"
  | "abschnitt-umbenannt"
  | "dienst-vorbereitet"
  | "dienst-eröffnet"
  | "dienst-nicht-durchgeführt"
  | "stelle-angelegt"
  | "stelle-umbenannt"
  | "geplanter-beginn-geändert"
  | "zum-rahmeneinsatz-erweitert"
  | "archiv-erzeugt"
  | "archiv-fehlgeschlagen"
  | "archiv-versendet"
  | "archiv-versand-fehlgeschlagen"
  // Nur noch in Einträgen aus der Zeit der Gerätelinks; neue gibt es nicht.
  | "gerätelinks-eingeschaltet"
  | "gerätelinks-ausgeschaltet";

export interface FrameOperationLogEntry {
  id: string;
  frameOperationId: string;
  occurredAt: Date;
  kind: FrameOperationLogKind;
  /** Nutzername als Momentaufnahme wie beim Urheber eines ETB-Eintrags. */
  actor: string | null;
  text: string;
}

interface FrameOperationLogRow {
  id: string;
  frame_operation_id: string;
  occurred_at: string | Date;
  kind: FrameOperationLogKind;
  actor: string | null;
  text: string;
}

const toEntry = (row: FrameOperationLogRow): FrameOperationLogEntry => ({
  id: row.id,
  frameOperationId: row.frame_operation_id,
  occurredAt: new Date(row.occurred_at),
  kind: row.kind,
  actor: row.actor,
  text: row.text,
});

const COLUMNS = "id, frame_operation_id, occurred_at, kind, actor, text";

/** Hängt einen Eintrag an; ändern oder löschen lässt er sich danach nicht mehr. */
export async function appendLogEntry(
  db: Queryable,
  input: {
    frameOperationId: string;
    kind: FrameOperationLogKind;
    actor: string | null;
    text: string;
  },
): Promise<FrameOperationLogEntry> {
  assertUuid(input.frameOperationId);
  const { rows } = await db.query<FrameOperationLogRow>(
    `INSERT INTO frame_operation_log (id, frame_operation_id, kind, actor, text)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${COLUMNS}`,
    [randomUUID(), input.frameOperationId, input.kind, input.actor, input.text],
  );
  return toEntry(rows[0]);
}

export async function listLogEntries(
  db: Queryable,
  frameOperationId: string,
): Promise<FrameOperationLogEntry[]> {
  const { rows } = await db.query<FrameOperationLogRow>(
    `SELECT ${COLUMNS} FROM frame_operation_log WHERE frame_operation_id = $1 ORDER BY occurred_at ASC, id ASC`,
    [frameOperationId],
  );
  return rows.map(toEntry);
}
