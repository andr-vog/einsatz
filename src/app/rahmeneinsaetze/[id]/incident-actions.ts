"use server";

import type { ActionResult } from "@/app/action-result";
import type { IncidentSite } from "@/incidents/incident";
import type { DeviceEntryInput } from "@/journal/device-entry";
import type { EntryContent } from "@/journal/entry-route";
import { archiveAfterLateEntry } from "@/server/archive/archives";
import { hasRight } from "@/server/auth/permissions";
import { actorName } from "@/server/auth/users";
import { frameOperationOfIncident } from "@/server/frame-operations/frame-operation-of";
import {
  addIncidentEntry,
  closeIncident,
  createIncident,
  reopenIncident,
  updateIncident,
} from "@/server/incidents/incidents";
import { requireDeviceEntry } from "@/server/journal/journal";
import {
  getPatientDb,
  patientRecordsEnabled,
} from "@/server/patient-records/patient-db";
import { assertObject } from "@/server/validation";
import {
  frameOperationAction,
  isFrameOperationClosed,
} from "./frame-operation-action";

/** Die Angaben eines Einsatzes aus dem Formular; der Meldezeitpunkt als ISO-Zeit. */
export interface IncidentInput {
  title: string;
  keyword: string | null;
  address: string | null;
  reporter: string | null;
  /** Abweichender Meldezeitpunkt (Nachtragung); ohne die Anlagezeit. */
  reportedAt: string | null;
}

/**
 * Legt einen Einsatz unter dem Rahmeneinsatz an, optional mit Einsatzstelle
 * (Position oder vorhandenes Kartenzeichen) und Freitext (auch Führungsassistenz).
 */
export async function createIncidentAction(
  frameOperationId: string,
  input: IncidentInput & {
    site: IncidentSite | null;
    sectionId?: string | null;
    freeText: string | null;
  },
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db, user) => {
      assertObject(input, "Ungültige Angaben zum Einsatz.");
      await createIncident(db, {
        frameOperationId,
        ...details(input),
        site: input.site,
        sectionId: input.sectionId,
        freeText: input.freeText,
        actor: actorName(user),
      });
      return frameOperationId;
    },
  );
}

/**
 * Ändert die angegebenen Angaben eines offenen Einsatzes – Bezeichnung,
 * Stichwort, Ort, Melder, Meldezeitpunkt, Einsatzstelle (Kartenzeichen oder
 * Position), Abschnitt –; was
 * fehlt, bleibt (auch Führungsassistenz).
 */
export async function updateIncidentAction(
  incidentId: string,
  input: Partial<IncidentInput> & {
    mapSymbolId?: string | null;
    /** Die Einsatzstelle an diese Position (gefunden mit „Auf Karte suchen“). */
    sitePosition?: { lat: number; lng: number };
    sectionId?: string | null;
  },
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfIncident(incidentId),
    },
    async (db, user) => {
      assertObject(input, "Ungültige Angaben zum Einsatz.");
      const incident = await updateIncident(db, {
        id: incidentId,
        ...details(input),
        mapSymbolId: input.mapSymbolId,
        sitePosition: input.sitePosition,
        sectionId: input.sectionId,
        // Eine wegfallende eigene Einsatzstelle mit Traccar-Gerät darf, wie
        // beim Löschen eines Kartenzeichens, nur Führung und Admin entfernen.
        mayReleaseTracker: hasRight(user.role, "einsätze-führen"),
        actor: actorName(user),
      });
      return incident.frameOperationId;
    },
  );
}

/** Schließt einen Einsatz ab; seine Fahrzeuge kehren in den Pool zurück (auch Führungsassistenz). */
export async function closeIncidentAction(
  incidentId: string,
  /** „An UHS übergeben“: die UHS, die den Einsatz übernimmt. */
  handOverTo: string | null = null,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfIncident(incidentId),
    },
    async (db, user) => {
      const incident = await closeIncident(db, {
        id: incidentId,
        actor: actorName(user),
        handOverTo,
      });
      return incident.frameOperationId;
    },
  );
}

/** Öffnet einen abgeschlossenen Einsatz wieder (nur Führung und Admin). */
export async function reopenIncidentAction(
  incidentId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-führen",
      frameOperation: frameOperationOfIncident(incidentId),
    },
    async (db, user) => {
      const incident = await reopenIncident(db, {
        id: incidentId,
        actor: actorName(user),
      });
      return incident.frameOperationId;
    },
  );
}

/** Ein manueller Eintrag im ETB eines offenen Einsatzes (auch Führungsassistenz). */
export async function addIncidentEntryAction(
  incidentId: string,
  content: EntryContent,
  device?: DeviceEntryInput,
): Promise<ActionResult> {
  const frameOperation = frameOperationOfIncident(incidentId);
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation, lateEntry: true },
    async (db, user) => {
      const entry = await addIncidentEntry(db, {
        incidentId,
        content,
        actor: actorName(user),
        client: requireDeviceEntry(device, actorName(user)),
      });
      if (
        entry.afterClose &&
        (await isFrameOperationClosed(db, entry.frameOperationId))
      ) {
        await archiveAfterLateEntry(
          db,
          entry.frameOperationId,
          actorName(user),
          patientRecordsEnabled() ? getPatientDb() : null,
        );
      }
      return entry.frameOperationId;
    },
  );
}

const details = <T extends Partial<IncidentInput>>(input: T) => ({
  title: input.title as T["title"],
  keyword: input.keyword,
  address: input.address,
  reporter: input.reporter,
  reportedAt:
    input.reportedAt === null || input.reportedAt === undefined
      ? input.reportedAt
      : new Date(input.reportedAt),
});
