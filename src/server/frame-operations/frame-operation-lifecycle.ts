import { NO_ROUTE } from "@/journal/entry-route";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { closeLocked, lockOpenIncidents } from "@/server/incidents/incidents";
import { appendEntry } from "@/server/journal/journal";
import { listSections } from "@/server/sections/sections";
import { listStations } from "@/server/strength/stations";
import { assertUuid } from "@/server/validation";
import { listFrameOperationVehicles } from "@/server/vehicles/frame-operation-vehicles";
import {
  endViewLinkConnectionsOf,
  revokeAllViewLinks,
} from "@/server/viewlinks/view-links";
import { formatStrength } from "@/strength/strength";
import { getFrameOperation, lockFrameOperation } from "./frame-operations";

/** Automatischer ETB-Eintrag beim Abschließen eines Rahmeneinsatzes. */
export const OPERATION_CLOSED_ENTRY_TEXT = "Rahmeneinsatz geschlossen";

/** Der erste ETB-Eintrag eines vorbereiteten Dienstes, mit „Dienst eröffnen“. */
export const SERVICE_OPENED_ENTRY_TEXT = "Dienst eröffnet";

/**
 * Schließt einen aktiven Rahmeneinsatz endgültig ab; wieder öffnen lässt er
 * sich nicht. Offene Einsätze schließt er vorher mit ab (je mit Abschluss im
 * ETB, ihre Fahrzeuge kehren in den Pool zurück); `actor` steht dort als
 * Urheber und als der, der abgeschlossen hat. Ist er nicht (mehr) aktiv,
 * geschieht nichts.
 */
export async function closeFrameOperation(
  db: Db,
  id: string,
  actor: string | null = null,
): Promise<void> {
  assertUuid(id);
  await db.transaction(async (tx: Queryable) => {
    // Rahmeneinsatz-Zeile sperren, damit parallele Abschlüsse nicht denselben
    // Meilenstein doppelt schreiben (Status prüfen erst nach der Sperre).
    if ((await lockFrameOperation(tx, id)) !== "active") return;
    const frameOperation = await getFrameOperation(tx, id);
    for (const incident of await lockOpenIncidents(tx, id)) {
      await closeLocked(tx, incident, actor);
    }
    await revokeAllViewLinks(tx, id, actor);
    // Ein Einzeleinsatz ist sein Einsatz: dessen Abschluss ist der einzige
    // Eintrag im ETB.
    if (frameOperation?.kind !== "single") {
      await appendEntry(tx, {
        frameOperationId: id,
        text: OPERATION_CLOSED_ENTRY_TEXT,
        type: "rahmeneinsatz-geschlossen",
        author: null,
        route: NO_ROUTE,
      });
    }
    // Erst zuletzt: ein abgeschlossener nimmt keine ETB-Einträge mehr an.
    await markClosed(tx, id, actor);
  });
  endViewLinkConnectionsOf(id);
}

/**
 * „Dienst eröffnen“: Ein Rahmeneinsatz in Vorbereitung wird aktiv, beginnt
 * jetzt und bekommt „Dienst eröffnet“ als ersten ETB-Eintrag mit `actor` als
 * Urheber. Ist er nicht (mehr) in Vorbereitung, geschieht nichts.
 */
export async function openPreparedFrameOperation(
  db: Db,
  id: string,
  actor: string,
): Promise<void> {
  assertUuid(id);
  await db.transaction(async (tx) => {
    if ((await lockFrameOperation(tx, id)) !== "planned") return;
    await tx.query(
      `UPDATE frame_operations SET status = 'active', started_at = clock_timestamp()
        WHERE id = $1`,
      [id],
    );
    await appendEntry(tx, {
      frameOperationId: id,
      text: await serviceOpenedText(tx, id),
      type: "rahmeneinsatz-eröffnet",
      author: actor,
      route: NO_ROUTE,
    });
    await appendLogEntry(tx, {
      frameOperationId: id,
      kind: "dienst-eröffnet",
      actor,
      text: "Dienst eröffnet",
    });
  });
}

/**
 * „Dienst eröffnet“ mit dem vorbereiteten Stand, je eine Zeile für
 * Abschnitte, Stellen und eingesetzte Fahrzeuge mit Besatzung (ab zwei
 * Fahrzeugen mit Gesamtbesatzung); ohne Vorbereitetes nur „Dienst
 * eröffnet“. Einsätze gibt es in der Vorbereitung nicht.
 */
async function serviceOpenedText(tx: Queryable, id: string): Promise<string> {
  const sections = await listSections(tx, id);
  const stations = await listStations(tx, id);
  const vehicles = await listFrameOperationVehicles(tx, id);
  const parts: string[] = [];
  if (sections.length > 0) {
    parts.push(`Abschnitte: ${sections.map((s) => s.name).join(", ")}`);
  }
  if (stations.length > 0) {
    parts.push(`Stellen: ${stations.map((s) => s.name).join(", ")}`);
  }
  if (vehicles.length > 0) {
    const list = vehicles.map(
      (v) => `${v.callSign} (${formatStrength(v.crew)})`,
    );
    if (vehicles.length > 1) {
      const total = vehicles.reduce(
        (sum, v) => ({
          leaders: sum.leaders + v.crew.leaders,
          subLeaders: sum.subLeaders + v.crew.subLeaders,
          crew: sum.crew + v.crew.crew,
        }),
        { leaders: 0, subLeaders: 0, crew: 0 },
      );
      list.push(`gesamt ${formatStrength(total)}`);
    }
    parts.push(`Fahrzeuge: ${list.join(", ")}`);
  }
  return parts.length === 0
    ? SERVICE_OPENED_ENTRY_TEXT
    : [SERVICE_OPENED_ENTRY_TEXT, ...parts].join("\n");
}

/**
 * „Nicht durchgeführt“: schließt einen Rahmeneinsatz in Vorbereitung ab, ohne
 * ihn zu eröffnen und ohne ETB-Eintrag; seine Ansichtslinks werden widerrufen.
 * Wieder öffnen lässt er sich nicht. Ist er nicht (mehr) in Vorbereitung,
 * geschieht nichts.
 */
export async function markFrameOperationNotConducted(
  db: Db,
  id: string,
  actor: string,
): Promise<void> {
  assertUuid(id);
  await db.transaction(async (tx) => {
    if ((await lockFrameOperation(tx, id)) !== "planned") return;
    await markClosed(tx, id, actor);
    await tx.query(
      "UPDATE frame_operations SET not_conducted = true WHERE id = $1",
      [id],
    );
    await revokeAllViewLinks(tx, id, actor);
    await appendLogEntry(tx, {
      frameOperationId: id,
      kind: "dienst-nicht-durchgeführt",
      actor,
      text: "Dienst nicht durchgeführt",
    });
  });
  endViewLinkConnectionsOf(id);
}

async function markClosed(
  tx: Queryable,
  id: string,
  actor: string | null,
): Promise<void> {
  await tx.query(
    `UPDATE frame_operations
        SET status = 'closed', closed_at = clock_timestamp(), closed_by = $2
      WHERE id = $1`,
    [id, actor],
  );
  // Mit dem Rahmeneinsatz endet jede Einteilung darin.
  await tx.query(
    `UPDATE assignments SET ended_at = clock_timestamp(), ended_by = $2
      WHERE frame_operation_id = $1 AND ended_at IS NULL`,
    [id, actor ?? "system"],
  );
}
