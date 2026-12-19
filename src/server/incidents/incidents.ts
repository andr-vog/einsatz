import { randomUUID } from "node:crypto";
import {
  type IncidentSite,
  incidentLabel,
  incidentName,
  type SymbolIncident,
} from "@/incidents/incident";
import { type EntryContent, NO_ROUTE } from "@/journal/entry-route";
import type { JournalEntryType } from "@/journal/entry-type";
import type { SymbolComposition } from "@/map/composition";
import { formatDecimalDegrees } from "@/map/coordinates";
import type { Db, Queryable } from "@/server/db/db";
import { isUniqueViolation } from "@/server/db/db";
import { isUuid } from "@/server/db/uuid";
import {
  appendLogEntry,
  type FrameOperationLogKind,
} from "@/server/frame-operation-log/frame-operation-log";
import {
  type FrameOperationKind,
  frameOperationKind,
  lockActiveFrameOperation,
  lockFrameOperationWithClose,
  lockOpenFrameOperation,
  NO_INCIDENTS_WHILE_PLANNED,
} from "@/server/frame-operations/frame-operations";
import {
  appendEntry,
  type DeviceEntry,
  type JournalEntry,
  requireEntryContent,
} from "@/server/journal/journal";
import {
  createMapSymbol,
  moveMapSymbol,
  removeMapSymbol,
  symbolName,
} from "@/server/mapsymbols/map-symbols";
import {
  assertLatLng,
  assertUuid,
  trimmedText,
  ValidationError,
} from "@/server/validation";
import { berlinTimeOfDay } from "@/strength/strength";

export type IncidentStatus = "open" | "closed";

/** Ein Einsatz unter einem Rahmeneinsatz (Backlog 13), z. B. ein verletzter Läufer. */
export interface Incident {
  id: string;
  frameOperationId: string;
  /** Laufende Nummer je Rahmeneinsatz, ab 1 („E 3“, „Einsatz 3“). */
  number: number;
  title: string;
  keyword: string | null;
  address: string | null;
  /** Die Einsatzstelle auf der Lagekarte, falls es eine gibt. */
  mapSymbolId: string | null;
  /** Ob der Einsatz diese Einsatzstelle selbst angelegt hat. */
  ownsSite: boolean;
  /** Der Abschnitt des Rahmeneinsatzes, zu dem er gehört, falls einer. */
  sectionId: string | null;
  reporter: string | null;
  reportedAt: Date;
  openedAt: Date;
  openedBy: string | null;
  closedAt: Date | null;
  closedBy: string | null;
  status: IncidentStatus;
}

interface Row {
  id: string;
  frame_operation_id: string;
  number: number;
  title: string;
  keyword: string | null;
  address: string | null;
  map_symbol_id: string | null;
  owns_site: boolean;
  section_id: string | null;
  reporter: string | null;
  reported_at: string | Date;
  opened_at: string | Date;
  opened_by: string | null;
  closed_at: string | Date | null;
  closed_by: string | null;
}

const toIncident = (row: Row): Incident => ({
  id: row.id,
  frameOperationId: row.frame_operation_id,
  number: row.number,
  title: row.title,
  keyword: row.keyword,
  address: row.address,
  mapSymbolId: row.map_symbol_id,
  ownsSite: row.owns_site,
  sectionId: row.section_id,
  reporter: row.reporter,
  reportedAt: new Date(row.reported_at),
  openedAt: new Date(row.opened_at),
  openedBy: row.opened_by,
  closedAt: row.closed_at ? new Date(row.closed_at) : null,
  closedBy: row.closed_by,
  status: row.closed_at ? "closed" : "open",
});

const COLUMNS = `id, frame_operation_id, number, title, keyword, address,
  map_symbol_id, owns_site, section_id, reporter, reported_at, opened_at, opened_by, closed_at,
  closed_by`;

/**
 * Die gespeicherte Komposition einer neuen Einsatzstelle: DV-102-Grundzeichen
 * „Anlass, Ereignis“ ohne Symbol, Bezeichnung „E 3“. Auf der Lagekarte steht
 * eine selbst angelegte Einsatzstelle als Stecknadel da (`owns_site`, siehe
 * `site-pin.ts`); das Zeichen bleibt fachlich der Rückfall, sobald sie nicht
 * mehr die eigene ist – etwa wenn ein späterer Einsatz die Einsatzstelle
 * eines abgeschlossenen übernimmt.
 */
export const INCIDENT_SITE_COMPOSITION: SymbolComposition = {
  grundzeichen: "anlass",
};

/** Wie ein Rahmeneinsatz höchstens 5 Minuten Uhrenabweichung hinnimmt. */
const FUTURE_TOLERANCE_MS = 5 * 60_000;

/** Die Angaben eines Einsatzes, die sich nach dem Anlegen noch ändern lassen. */
export interface IncidentDetails {
  title: string;
  keyword?: string | null;
  address?: string | null;
  reporter?: string | null;
  /** Abweichender Meldezeitpunkt (Nachtragung); ohne die Anlagezeit. */
  reportedAt?: Date | null;
}

interface Details {
  title: string;
  keyword: string | null;
  address: string | null;
  reporter: string | null;
  reportedAt: Date | null;
}

function requireDetails(input: IncidentDetails): Details {
  return {
    title: requireTitle(input.title),
    keyword: optional(input.keyword, "Das Stichwort", 100),
    address: optional(input.address, "Der Ort", 300),
    reporter: optional(input.reporter, "Der Melder", 200),
    reportedAt: requireReportedAt(input.reportedAt),
  };
}

/** Nur die angegebenen Angaben; was fehlt (`undefined`), bleibt unverändert. */
function requireChangedDetails(
  input: Partial<IncidentDetails>,
): Partial<Omit<Details, "reportedAt"> & { reportedAt: Date }> {
  const given = <T>(value: unknown, check: () => T): T | undefined =>
    value === undefined ? undefined : check();
  return {
    title: given(input.title, () => requireTitle(input.title)),
    keyword: given(input.keyword, () =>
      optional(input.keyword, "Das Stichwort", 100),
    ),
    address: given(input.address, () =>
      optional(input.address, "Der Ort", 300),
    ),
    reporter: given(input.reporter, () =>
      optional(input.reporter, "Der Melder", 200),
    ),
    reportedAt: requireReportedAt(input.reportedAt) ?? undefined,
  };
}

function requireTitle(value: unknown): string {
  const title = trimmedText(value, "Die Bezeichnung", 200);
  if (!title)
    throw new ValidationError("Die Bezeichnung darf nicht leer sein.");
  return title;
}

/**
 * Eine optionale ID aus der Action-Grenze: fehlt sie, bleibt es beim
 * Bisherigen (`undefined`); `null` und der leere Text heißen „keine“.
 */
function optionalId(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  assertUuid(value);
  return value;
}

function optional(value: unknown, field: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  return trimmedText(value, field, max) || null;
}

function requireReportedAt(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError("Ungültiger Meldezeitpunkt.");
  }
  if (date.getTime() > Date.now() + FUTURE_TOLERANCE_MS) {
    throw new ValidationError("Der Meldezeitpunkt liegt in der Zukunft.");
  }
  return date;
}

/**
 * Legt einen Einsatz unter einem offenen Rahmeneinsatz an: nächste laufende
 * Nummer, optional eine Einsatzstelle (neu an einer Position oder ein
 * vorhandenes Kartenzeichen) und ein Freitext als erster Eintrag seines ETB.
 * Ins ETB des Rahmeneinsatzes geht nur die Eröffnung, dazu das technische
 * Protokoll.
 */
export async function createIncident(
  db: Db,
  input: IncidentDetails & {
    frameOperationId: string;
    site?: IncidentSite | null;
    /** Der Abschnitt des Rahmeneinsatzes, falls einer. */
    sectionId?: string | null;
    freeText?: string | null;
    actor: string;
  },
): Promise<Incident> {
  assertUuid(input.frameOperationId);
  const checked = requireNewIncident(input);
  return db.transaction((tx) => openIncident(tx, input, checked));
}

/** Was ein neuer Einsatz angibt, geprüft an der Action-Grenze. */
export interface NewIncident {
  sectionId: string | null;
  details: Details;
  site: IncidentSite | null;
  freeText: string | null;
}

/** Prüft die Angaben eines neuen Einsatzes, bevor eine Transaktion beginnt. */
export function requireNewIncident(
  input: IncidentDetails & {
    site?: IncidentSite | null;
    sectionId?: string | null;
    freeText?: string | null;
  },
): NewIncident {
  return {
    sectionId: optionalId(input.sectionId) ?? null,
    details: requireDetails(input),
    site: requireSite(input.site),
    freeText: requireFreeText(input.freeText),
  };
}

/**
 * Legt einen Einsatz in der Transaktion des Aufrufers an ({@link createIncident},
 * oder mit dem Einzeleinsatz zusammen). Ein Einzeleinsatz hat genau einen.
 */
export async function openIncident(
  tx: Queryable,
  input: { frameOperationId: string; actor: string },
  checked: NewIncident,
): Promise<Incident> {
  const { sectionId, details, site, freeText } = checked;
  await lockActiveFrameOperation(
    tx,
    input.frameOperationId,
    NO_INCIDENTS_WHILE_PLANNED,
  );
  const kind = await frameOperationKind(tx, input.frameOperationId);
  const { rows: next } = await tx.query<{ next: number }>(
    `SELECT COALESCE(MAX(number), 0) + 1 AS next FROM incidents
      WHERE frame_operation_id = $1`,
    [input.frameOperationId],
  );
  const number = next[0].next;
  if (kind === "single" && number > 1) {
    throw new ValidationError(MORE_INCIDENTS_AFTER_EXPANDING);
  }
  const sectionName = sectionId
    ? await requireSectionName(tx, input.frameOperationId, sectionId)
    : null;

  let mapSymbolId: string | null = null;
  const ownsSite = site !== null && !("mapSymbolId" in site);
  if (site && "mapSymbolId" in site) {
    await requireFreeSite(tx, input.frameOperationId, site.mapSymbolId, null);
    mapSymbolId = site.mapSymbolId;
  } else if (site) {
    const symbol = await createMapSymbol(tx, {
      frameOperationId: input.frameOperationId,
      composition: {
        ...INCIDENT_SITE_COMPOSITION,
        text: incidentLabel(number),
      },
      lat: site.lat,
      lng: site.lng,
    });
    mapSymbolId = symbol.id;
  }

  // Ohne abweichenden Meldezeitpunkt gilt die Eröffnung als Meldung.
  const { rows } = await tx.query<Row>(
    `INSERT INTO incidents (id, frame_operation_id, number, title, keyword,
       address, map_symbol_id, reporter, reported_at, opened_at, opened_by,
       owns_site, section_id)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9, t), t, $10, $11, $12
       FROM (SELECT clock_timestamp() AS t) AS now
     RETURNING ${COLUMNS}`,
    [
      randomUUID(),
      input.frameOperationId,
      number,
      details.title,
      details.keyword,
      details.address,
      mapSymbolId,
      details.reporter,
      details.reportedAt,
      input.actor,
      ownsSite,
      sectionId,
    ],
  );
  const incident = toIncident(rows[0]);

  await milestone(tx, incident, input.actor, {
    type: "einsatz-eröffnet",
    kind: "einsatz-eröffnet",
    text: openingText(incident, details.reportedAt !== null, sectionName, kind),
  });
  if (freeText) {
    await appendEntry(tx, {
      frameOperationId: incident.frameOperationId,
      incidentId: incident.id,
      text: freeText,
      type: "manuell",
      author: input.actor,
      route: NO_ROUTE,
    });
  }
  return incident;
}

/**
 * Die Einsatzstelle aus der Action-Grenze: keine, eine Position aus Zahlen
 * oder die ID eines Kartenzeichens – nichts anderes, auch keine Mischung.
 */
function requireSite(value: unknown): IncidentSite | null {
  if (value === null || value === undefined) return null;
  const invalid = new ValidationError("Ungültige Einsatzstelle.");
  if (typeof value !== "object" || Array.isArray(value)) throw invalid;
  const keys = Object.keys(value).sort().join(",");
  const site = value as Record<string, unknown>;
  if (keys === "mapSymbolId" && typeof site.mapSymbolId === "string") {
    assertUuid(site.mapSymbolId);
    return { mapSymbolId: site.mapSymbolId };
  }
  if (
    keys === "lat,lng" &&
    typeof site.lat === "number" &&
    typeof site.lng === "number"
  ) {
    assertLatLng(site.lat, site.lng);
    return { lat: site.lat, lng: site.lng };
  }
  throw invalid;
}

function requireFreeText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new ValidationError("Ungültiger Freitext.");
  }
  return value.trim() || null;
}

/** „Einsatz 3 eröffnet: Bezeichnung – Stichwort … – Ort: … – Melder: … – gemeldet 14:05“. */
function openingText(
  incident: Incident,
  reportedLater: boolean,
  sectionName: string | null,
  kind: FrameOperationKind,
): string {
  const parts = [
    `${nameIn(kind, incident.number)} eröffnet: ${incident.title}`,
  ];
  if (incident.keyword) parts.push(`Stichwort ${incident.keyword}`);
  if (incident.address) parts.push(`Ort: ${incident.address}`);
  if (incident.reporter) parts.push(`Melder: ${incident.reporter}`);
  if (reportedLater)
    parts.push(`gemeldet ${berlinTimeOfDay(incident.reportedAt)}`);
  if (sectionName) parts.push(`Abschnitt ${sectionName}`);
  return parts.join(" – ");
}

/**
 * Ändert Bezeichnung, Stichwort, Ort, Melder, Meldezeitpunkt, Einsatzstelle
 * und Abschnitt eines offenen Einsatzes. Nur die angegebenen Angaben
 * ändern sich; was fehlt, bleibt, so überschreibt niemand eine gleichzeitige
 * Änderung eines anderen an einer anderen Angabe. Jede Änderung steht im
 * technischen Protokoll des Rahmeneinsatzes, nicht im ETB; ändert sich
 * nichts, geschieht nichts.
 */
export async function updateIncident(
  db: Db,
  input: Partial<IncidentDetails> & {
    id: string;
    /** Neue Einsatzstelle (Kartenzeichen), `null` ohne; fehlt sie, bleibt sie. */
    mapSymbolId?: string | null;
    /**
     * Die Einsatzstelle an diese Position: eine eigene wird verschoben, sonst
     * entsteht eine neue eigene; nicht zusammen mit `mapSymbolId`.
     */
    sitePosition?: { lat: number; lng: number };
    /** Neuer Abschnitt, `null` ohne; fehlt er, bleibt er. */
    sectionId?: string | null;
    /** Ob ein Kartenzeichen mit Traccar-Gerät wegfallen darf (Führung, Admin). */
    mayReleaseTracker?: boolean;
    actor: string;
  },
): Promise<Incident> {
  const changed = requireChangedDetails(input);
  const sitePosition = requireSitePosition(input);
  const newSymbolId = optionalId(input.mapSymbolId);
  const newSectionId = optionalId(input.sectionId);
  return db.transaction(async (tx) => {
    const incident = await lockIncident(tx, input.id);
    requireOpen(incident);
    const keep = <T>(value: T | undefined, current: T): T =>
      value === undefined ? current : value;
    const details = {
      title: keep(changed.title, incident.title),
      keyword: keep(changed.keyword, incident.keyword),
      address: keep(changed.address, incident.address),
      reporter: keep(changed.reporter, incident.reporter),
    };
    const reportedAt = keep(changed.reportedAt, incident.reportedAt);
    let mapSymbolId = keep(newSymbolId, incident.mapSymbolId);
    const sectionId = keep(newSectionId, incident.sectionId);
    let ownsNewSite = false;
    let siteMoved: string | null = null;
    if (sitePosition && incident.ownsSite && incident.mapSymbolId) {
      // Folgt sie einem Traccar-Gerät, holte die nächste Meldung sie zurück.
      const { rows: tracked } = await tx.query(
        "SELECT 1 FROM map_symbols WHERE id = $1 AND traccar_device_id IS NOT NULL",
        [incident.mapSymbolId],
      );
      if (tracked.length > 0) {
        throw new ValidationError(
          "Die Einsatzstelle folgt einem Traccar-Gerät; ihre Position kommt von dort.",
        );
      }
      await moveMapSymbol(
        tx,
        incident.frameOperationId,
        incident.mapSymbolId,
        sitePosition.lat,
        sitePosition.lng,
      );
      siteMoved = `Einsatzstelle verschoben nach ${formatDecimalDegrees(sitePosition)}`;
    } else if (sitePosition) {
      const symbol = await createMapSymbol(tx, {
        frameOperationId: incident.frameOperationId,
        composition: {
          ...INCIDENT_SITE_COMPOSITION,
          text: incidentLabel(incident.number),
        },
        lat: sitePosition.lat,
        lng: sitePosition.lng,
      });
      mapSymbolId = symbol.id;
      ownsNewSite = true;
    }
    let siteChange: string | null = null;
    if (mapSymbolId !== incident.mapSymbolId) {
      if (mapSymbolId && !ownsNewSite) {
        await requireFreeSite(
          tx,
          incident.frameOperationId,
          mapSymbolId,
          incident.id,
        );
      }
      siteChange = change(
        "Einsatzstelle",
        await siteName(tx, incident.mapSymbolId),
        await siteName(tx, mapSymbolId),
      );
    }
    const changes = [
      change("Bezeichnung", incident.title, details.title),
      change("Stichwort", incident.keyword, details.keyword),
      change("Ort", incident.address, details.address),
      change("Melder", incident.reporter, details.reporter),
      reportedAt.getTime() === incident.reportedAt.getTime()
        ? null
        : `Meldezeitpunkt ${berlinTimeOfDay(incident.reportedAt)} → ${berlinTimeOfDay(reportedAt)}`,
      siteChange,
      siteMoved,
      sectionId === incident.sectionId
        ? null
        : change(
            "Abschnitt",
            await sectionName(tx, incident.sectionId),
            sectionId
              ? await requireSectionName(
                  tx,
                  incident.frameOperationId,
                  sectionId,
                )
              : null,
          ),
    ].filter((c): c is string => c !== null);
    if (changes.length === 0) return incident;
    const { rows } = await tx.query<Row>(
      `UPDATE incidents
          SET title = $2, keyword = $3, address = $4, reporter = $5,
              reported_at = $6, map_symbol_id = $7, section_id = $8,
              owns_site = $9 OR
                (owns_site AND map_symbol_id IS NOT DISTINCT FROM $7)
        WHERE id = $1
        RETURNING ${COLUMNS}`,
      [
        incident.id,
        details.title,
        details.keyword,
        details.address,
        details.reporter,
        reportedAt,
        mapSymbolId,
        sectionId,
        ownsNewSite,
      ],
    );
    await appendLogEntry(tx, {
      frameOperationId: incident.frameOperationId,
      kind: "einsatz-geändert",
      actor: input.actor,
      text: `${incidentName(incident.number)} geändert: ${changes.join("; ")}`,
    });
    // Eine selbst angelegte Einsatzstelle, die nicht mehr gebraucht wird,
    // verschwindet von der Lagekarte.
    if (incident.ownsSite && incident.mapSymbolId && siteChange) {
      await appendLogEntry(tx, {
        frameOperationId: incident.frameOperationId,
        kind: "einsatz-geändert",
        actor: input.actor,
        text: `Selbst angelegte Einsatzstelle „${await siteName(tx, incident.mapSymbolId)}“ von ${incidentName(incident.number)} entfernt`,
      });
      await removeMapSymbol(
        tx,
        incident.frameOperationId,
        incident.mapSymbolId,
        input.actor,
        input.mayReleaseTracker ?? false,
      );
    }
    return toIncident(rows[0]);
  });
}

/**
 * Die neue Position der Einsatzstelle beim Bearbeiten, oder keine. Eine
 * Position und ein Kartenzeichen zugleich sind widersprüchlich.
 */
function requireSitePosition(input: {
  sitePosition?: unknown;
  mapSymbolId?: unknown;
}): { lat: number; lng: number } | undefined {
  if (input.sitePosition === undefined) return undefined;
  const site = requireSite(input.sitePosition);
  if (!site || "mapSymbolId" in site || input.mapSymbolId !== undefined) {
    throw new ValidationError("Ungültige Einsatzstelle.");
  }
  return site;
}

/** Die Bezeichnung eines Kartenzeichens fürs Protokoll; ohne eines „–“ (null). */
async function siteName(
  tx: Queryable,
  mapSymbolId: string | null,
): Promise<string | null> {
  if (!mapSymbolId) return null;
  const { rows } = await tx.query<{ composition: SymbolComposition }>(
    "SELECT composition FROM map_symbols WHERE id = $1",
    [mapSymbolId],
  );
  return rows[0] ? symbolName(rows[0].composition) : null;
}

/** Der Name eines Abschnitts fürs Protokoll; ohne einen „–“ (null). */
async function sectionName(
  tx: Queryable,
  sectionId: string | null,
): Promise<string | null> {
  if (!sectionId) return null;
  const { rows } = await tx.query<{ name: string }>(
    "SELECT name FROM sections WHERE id = $1",
    [sectionId],
  );
  return rows[0]?.name ?? null;
}

/**
 * Der Name eines Abschnitts, der zum Rahmeneinsatz gehören muss; der
 * zusammengesetzte Fremdschlüssel ist der Rückhalt.
 */
async function requireSectionName(
  tx: Queryable,
  frameOperationId: string,
  sectionId: string,
): Promise<string> {
  const { rows } = await tx.query<{ name: string }>(
    "SELECT name FROM sections WHERE id = $1 AND frame_operation_id = $2",
    [sectionId, frameOperationId],
  );
  if (!rows[0]) throw new ValidationError("Abschnitt nicht gefunden.");
  return rows[0].name;
}

const change = (field: string, before: string | null, after: string | null) =>
  before === after ? null : `${field} „${before ?? "–"}“ → „${after ?? "–"}“`;

/**
 * Schließt einen offenen Einsatz ab; seine Fahrzeuge kehren in den Pool
 * zurück. Ins ETB des Rahmeneinsatzes und ins technische Protokoll geht der
 * Abschluss, die Rückkehr nur ins Protokoll. Mit `handOverTo` endet er mit
 * „an UHS übergeben“: Die UHS sieht ihn dann unter „Angekündigt“.
 */
export async function closeIncident(
  db: Db,
  input: { id: string; actor: string; handOverTo?: string | null },
): Promise<Incident> {
  const handOverTo = input.handOverTo ?? null;
  if (handOverTo !== null) assertUuid(handOverTo);
  return db.transaction(async (tx) => {
    const incident = await lockIncident(tx, input.id);
    return closeLocked(tx, incident, input.actor, handOverTo);
  });
}

/**
 * Schließt einen schon gesperrten, offenen Einsatz ab. Für den Abschluss
 * des Rahmeneinsatzes, der seine offenen Einsätze mitnimmt.
 */
export async function closeLocked(
  tx: Queryable,
  incident: Incident,
  actor: string | null,
  handOverTo: string | null = null,
): Promise<Incident> {
  requireOpen(incident);
  let uhs: string | null = null;
  if (handOverTo !== null) {
    const { rows: found } = await tx.query<{ name: string }>(
      `SELECT name FROM stations
        WHERE id = $1 AND frame_operation_id = $2 AND kind = 'uhs'`,
      [handOverTo, incident.frameOperationId],
    );
    if (!found[0]) throw new ValidationError("Stelle nicht gefunden.");
    uhs = found[0].name;
  }
  // Seine Fahrzeuge kehren in den Pool zurück, ihr Status bleibt.
  const { rows: returned } = await tx.query<{ call_sign: string }>(
    `WITH r AS (
       UPDATE frame_operation_vehicles SET incident_id = NULL
        WHERE incident_id = $1 RETURNING call_sign)
     SELECT call_sign FROM r ORDER BY lower(call_sign)`,
    [incident.id],
  );
  for (const { call_sign } of returned) {
    await appendLogEntry(tx, {
      frameOperationId: incident.frameOperationId,
      kind: "fahrzeug-zurück-im-pool",
      actor,
      text: `Fahrzeug „${call_sign}“ aus ${incidentName(incident.number)} zurück im Pool`,
    });
  }
  const { rows } = await tx.query<Row>(
    `UPDATE incidents SET closed_at = clock_timestamp(), closed_by = $2,
            handed_to_station_id = $3,
            handed_vehicles = CASE WHEN $3::uuid IS NULL THEN NULL ELSE $4 END
      WHERE id = $1
      RETURNING ${COLUMNS}`,
    [
      incident.id,
      actor,
      handOverTo,
      returned.map((r) => r.call_sign).join(", ") || null,
    ],
  );
  const closed = toIncident(rows[0]);
  const kind = await frameOperationKind(tx, closed.frameOperationId);
  await milestone(tx, closed, actor, {
    type: "einsatz-abgeschlossen",
    kind: "einsatz-abgeschlossen",
    text: uhs
      ? `${nameIn(kind, closed.number)} an ${uhs} übergeben und abgeschlossen: ${closed.title}`
      : `${nameIn(kind, closed.number)} abgeschlossen: ${closed.title}`,
  });
  return closed;
}

/**
 * Öffnet einen abgeschlossenen Einsatz wieder; Fahrzeuge kehren dabei nicht
 * zurück. Steht im ETB des Rahmeneinsatzes und im technischen Protokoll.
 */
export async function reopenIncident(
  db: Db,
  input: { id: string; actor: string },
): Promise<Incident> {
  return db.transaction(async (tx) =>
    reopenLocked(tx, await lockIncident(tx, input.id), input.actor),
  );
}

/**
 * Öffnet einen schon gesperrten, abgeschlossenen Einsatz wieder. Auch für das
 * Wiederöffnen eines Einzeleinsatzes, das seinen Einsatz mitnimmt.
 */
export async function reopenLocked(
  tx: Queryable,
  incident: Incident,
  actor: string | null,
): Promise<Incident> {
  if (incident.status !== "closed") {
    throw new ValidationError(
      `${incidentName(incident.number)} ist nicht abgeschlossen.`,
    );
  }
  let rows: Row[];
  try {
    ({ rows } = await tx.query<Row>(
      `UPDATE incidents SET closed_at = NULL, closed_by = NULL,
              handed_to_station_id = NULL, handed_vehicles = NULL,
              uhs_done_at = NULL, uhs_done_by = NULL
        WHERE id = $1
        RETURNING ${COLUMNS}`,
      [incident.id],
    ));
  } catch (error) {
    // Seine Einsatzstelle ist inzwischen die eines anderen offenen Einsatzes.
    if (isUniqueViolation(error)) {
      throw new ValidationError(
        "Die Einsatzstelle gehört inzwischen zu einem anderen offenen Einsatz.",
      );
    }
    throw error;
  }
  const reopened = toIncident(rows[0]);
  const kind = await frameOperationKind(tx, reopened.frameOperationId);
  await milestone(tx, reopened, actor, {
    type: "einsatz-wieder-geöffnet",
    kind: "einsatz-wieder-geöffnet",
    text: `${nameIn(kind, reopened.number)} wieder geöffnet: ${reopened.title}`,
  });
  return reopened;
}

/**
 * Hängt einen manuellen Eintrag (mit Von, An und Weg) an das ETB eines
 * offenen Einsatzes an; an das eines abgeschlossenen nur einen offline vor dem
 * Abschluss erfassten, bis 24 Stunden danach (Nachtrag nach Abschluss).
 */
export async function addIncidentEntry(
  db: Db,
  input: {
    incidentId: string;
    content: EntryContent;
    actor: string;
    /** Vom Gerät geschrieben (Offline-Modus), siehe {@link appendEntry}. */
    client?: DeviceEntry;
  },
): Promise<JournalEntry> {
  const { text, ...route } = requireEntryContent(input.content);
  return db.transaction(async (tx) => {
    // Wie lockIncident, aber auch in einem abgeschlossenen Rahmeneinsatz.
    const found = await getIncident(tx, input.incidentId);
    if (!found) throw new ValidationError("Einsatz nicht gefunden.");
    await lockFrameOperationWithClose(tx, found.frameOperationId);
    const {
      rows: [row],
    } = await tx.query<Row>(
      `SELECT ${COLUMNS} FROM incidents WHERE id = $1 FOR UPDATE`,
      [found.id],
    );
    const incident = toIncident(row);
    // Abgeschlossen nimmt es nur noch den Nachtrag nach Abschluss an; das
    // prüft appendEntry nach dem Abgleich doppelt gesendeter Einträge.
    return appendEntry(tx, {
      frameOperationId: incident.frameOperationId,
      incidentId: incident.id,
      text,
      type: "manuell",
      author: input.actor,
      route,
      client: input.client,
      incidentClosed: incident.closedAt
        ? {
            at: incident.closedAt,
            message: `${incidentName(incident.number)} ist abgeschlossen.`,
          }
        : undefined,
    });
  });
}

/** Die Einsätze eines Rahmeneinsatzes, nach Nummer. */
export async function listIncidents(
  db: Queryable,
  frameOperationId: string,
): Promise<Incident[]> {
  assertUuid(frameOperationId);
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM incidents WHERE frame_operation_id = $1
      ORDER BY number`,
    [frameOperationId],
  );
  return rows.map(toIncident);
}

export async function getIncident(
  db: Queryable,
  id: string,
): Promise<Incident | null> {
  if (!isUuid(id)) return null;
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM incidents WHERE id = $1`,
    [id],
  );
  return rows[0] ? toIncident(rows[0]) : null;
}

/**
 * Je Kartenzeichen der Einsatz, dessen Einsatzstelle es ist: der offene,
 * sonst der zuletzt abgeschlossene; mit den Funkrufnamen seiner Fahrzeuge.
 */
export async function listSymbolIncidents(
  db: Queryable,
  frameOperationId: string,
): Promise<Map<string, SymbolIncident>> {
  const { rows } = await db.query<{
    map_symbol_id: string;
    number: number;
    title: string;
    closed: boolean;
    owns_site: boolean;
    single: boolean;
    call_signs: string[];
  }>(
    `SELECT DISTINCT ON (i.map_symbol_id)
            i.map_symbol_id, i.number, i.title, i.closed_at IS NOT NULL AS closed,
            i.owns_site,
            (SELECT o.kind = 'single' FROM frame_operations o
              WHERE o.id = i.frame_operation_id) AS single,
            ARRAY(SELECT v.call_sign FROM frame_operation_vehicles v
                   WHERE v.incident_id = i.id AND v.released_at IS NULL
                   ORDER BY lower(v.call_sign), v.id) AS call_signs
       FROM incidents i
      WHERE i.frame_operation_id = $1 AND i.map_symbol_id IS NOT NULL
      ORDER BY i.map_symbol_id, (i.closed_at IS NULL) DESC,
               i.closed_at DESC, i.number DESC`,
    [frameOperationId],
  );
  return new Map(
    rows.map((r) => [
      r.map_symbol_id,
      {
        number: r.number,
        title: r.title,
        callSigns: r.call_signs,
        assigned: r.call_signs.length > 0,
        closed: r.closed,
        ownsSite: r.owns_site,
        single: r.single,
      },
    ]),
  );
}

/** Die offenen Einsätze eines Rahmeneinsatzes, gesperrt, nach Nummer. */
export async function lockOpenIncidents(
  tx: Queryable,
  frameOperationId: string,
): Promise<Incident[]> {
  const { rows } = await tx.query<Row>(
    `SELECT ${COLUMNS} FROM incidents
      WHERE frame_operation_id = $1 AND closed_at IS NULL
      ORDER BY number FOR UPDATE`,
    [frameOperationId],
  );
  return rows.map(toIncident);
}

/**
 * Sperrt einen Einsatz samt seinem Rahmeneinsatz für eine Änderung: erst
 * den Rahmeneinsatz (er muss offen sein), dann den Einsatz. Nur in einer
 * Transaktion.
 */
export async function lockIncident(
  tx: Queryable,
  id: string,
): Promise<Incident> {
  const incident = await getIncident(tx, id);
  if (!incident) throw new ValidationError("Einsatz nicht gefunden.");
  await lockOpenFrameOperation(tx, incident.frameOperationId);
  const { rows } = await tx.query<Row>(
    `SELECT ${COLUMNS} FROM incidents WHERE id = $1 FOR UPDATE`,
    [id],
  );
  return toIncident(rows[0]);
}

/** Weist einen abgeschlossenen Einsatz ab. */
export function requireOpen(incident: Incident): void {
  if (incident.status !== "open") {
    throw new ValidationError(
      `${incidentName(incident.number)} ist abgeschlossen.`,
    );
  }
}

/**
 * Prüft, dass das Kartenzeichen zum Rahmeneinsatz gehört und nicht schon
 * die Einsatzstelle eines anderen offenen Einsatzes ist. Läuft unter der
 * Sperre des Rahmeneinsatzes; der eindeutige Index ist der Rückhalt.
 */
async function requireFreeSite(
  tx: Queryable,
  frameOperationId: string,
  mapSymbolId: string,
  exceptIncidentId: string | null,
): Promise<void> {
  const { rows: symbol } = await tx.query(
    "SELECT 1 FROM map_symbols WHERE id = $1 AND frame_operation_id = $2",
    [mapSymbolId, frameOperationId],
  );
  if (!symbol[0]) throw new ValidationError("Kartenzeichen nicht gefunden.");
  const { rows: taken } = await tx.query<{ number: number }>(
    `SELECT number FROM incidents
      WHERE map_symbol_id = $1 AND closed_at IS NULL
        AND id IS DISTINCT FROM $2`,
    [mapSymbolId, exceptIncidentId],
  );
  if (taken[0]) {
    throw new ValidationError(
      `Dieses Kartenzeichen ist schon die Einsatzstelle von ${incidentName(taken[0].number)}.`,
    );
  }
}

/** Warum ein Einzeleinsatz keinen zweiten Einsatz annimmt. */
export const MORE_INCIDENTS_AFTER_EXPANDING =
  "Weitere Einsätze gibt es erst nach „Zum Rahmeneinsatz erweitern“.";

/**
 * Wie ein Einsatz in den Texten seiner Eröffnung, seines Abschlusses und
 * seiner Wiedereröffnung heißt: „Einsatz 3“, im Einzeleinsatz ohne Nummer.
 */
const nameIn = (kind: FrameOperationKind, number: number) =>
  kind === "single" ? "Einsatz" : incidentName(number);

/** Eröffnung, Abschluss, Wiedereröffnung: ins Rahmen-ETB und ins Protokoll. */
async function milestone(
  tx: Queryable,
  incident: Incident,
  actor: string | null,
  entry: { type: JournalEntryType; kind: FrameOperationLogKind; text: string },
): Promise<void> {
  await appendEntry(tx, {
    frameOperationId: incident.frameOperationId,
    text: entry.text,
    type: entry.type,
    author: actor,
    route: NO_ROUTE,
  });
  await appendLogEntry(tx, {
    frameOperationId: incident.frameOperationId,
    kind: entry.kind,
    actor,
    text: entry.text,
  });
}
