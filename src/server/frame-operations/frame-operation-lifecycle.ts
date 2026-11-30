import { NO_ROUTE } from "@/journal/entry-route";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import {
  closeLocked,
  listIncidents,
  lockIncident,
  lockOpenIncidents,
  reopenLocked,
} from "@/server/incidents/incidents";
import { appendEntry } from "@/server/journal/journal";
import { listSections } from "@/server/sections/sections";
import { listStations } from "@/server/strength/stations";
import { assertUuid } from "@/server/validation";
import { listFrameOperationVehicles } from "@/server/vehicles/frame-operation-vehicles";
import { deleteAllViewLinks } from "@/server/viewlinks/view-links";
import { formatStrength } from "@/strength/strength";
import { OPERATION_OPENED_ENTRY_TEXT } from "./create-frame-operation";
import {
  getFrameOperation,
  lockFrameOperation,
  setFrameOperationStatus,
} from "./frame-operations";

/** Automatischer ETB-Eintrag beim Abschließen eines Rahmeneinsatzes. */
export const OPERATION_CLOSED_ENTRY_TEXT = "Rahmeneinsatz geschlossen";

/** Der erste ETB-Eintrag eines vorbereiteten Dienstes, mit „Dienst eröffnen“. */
export const SERVICE_OPENED_ENTRY_TEXT = "Dienst eröffnet";

/**
 * Schließt einen aktiven Rahmeneinsatz ab. Offene Einsätze schließt er
 * vorher mit ab (je mit Abschluss im ETB, ihre Fahrzeuge kehren in den Pool
 * zurück); `actor` steht dort als Urheber.
 */
export async function closeFrameOperation(
  db: Db,
  id: string,
  actor: string | null = null,
): Promise<void> {
  await transition(db, id, {
    from: "active",
    to: "closed",
    text: OPERATION_CLOSED_ENTRY_TEXT,
    type: "rahmeneinsatz-geschlossen",
    actor,
  });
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
 * „Dienst eröffnet“ mit dem vorbereiteten Stand, einzeilig wie jeder
 * ETB-Text: Abschnitte, Stellen und eingesetzte Fahrzeuge mit Besatzung
 * (ab zwei Fahrzeugen mit Gesamtbesatzung); ohne Vorbereitetes nur
 * „Dienst eröffnet“. Einsätze gibt es in der Vorbereitung nicht.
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
    : `${SERVICE_OPENED_ENTRY_TEXT} – ${parts.join(" · ")}`;
}

/**
 * „Nicht durchgeführt“: schließt einen Rahmeneinsatz in Vorbereitung ab, ohne
 * ihn zu eröffnen und ohne ETB-Eintrag; seine Ansichtslinks werden gelöscht.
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
    await tx.query(
      `UPDATE frame_operations SET status = 'closed', not_conducted = true
        WHERE id = $1`,
      [id],
    );
    await deleteAllViewLinks(tx, id);
    await appendLogEntry(tx, {
      frameOperationId: id,
      kind: "dienst-nicht-durchgeführt",
      actor,
      text: "Dienst nicht durchgeführt",
    });
  });
}

/**
 * Öffnet einen abgeschlossenen Rahmeneinsatz wieder; seine Einsätze bleiben
 * abgeschlossen. Ein Einzeleinsatz öffnet seinen Einsatz mit (`actor` steht
 * dort als Urheber). Ein nicht durchgeführter lässt sich nicht wieder öffnen.
 */
export async function reopenFrameOperation(
  db: Db,
  id: string,
  actor: string | null = null,
): Promise<void> {
  await transition(db, id, {
    from: "closed",
    to: "active",
    text: OPERATION_OPENED_ENTRY_TEXT,
    type: "rahmeneinsatz-eröffnet",
    actor,
  });
}

async function transition(
  db: Db,
  id: string,
  change: {
    from: "active" | "closed";
    to: "active" | "closed";
    text: string;
    type: "rahmeneinsatz-geschlossen" | "rahmeneinsatz-eröffnet";
    actor: string | null;
  },
): Promise<void> {
  assertUuid(id);
  await db.transaction(async (tx: Queryable) => {
    // Rahmeneinsatz-Zeile sperren, damit parallele Übergänge nicht denselben
    // Meilenstein doppelt schreiben (Status prüfen erst nach der Sperre).
    await lockFrameOperation(tx, id);
    const frameOperation = await getFrameOperation(tx, id);
    if (frameOperation?.status !== change.from) return; // kein No-op-Meilenstein
    if (frameOperation.notConducted) return;
    await setFrameOperationStatus(tx, id, change.to);
    if (change.to === "closed") {
      for (const incident of await lockOpenIncidents(tx, id)) {
        await closeLocked(tx, incident, change.actor);
      }
      // Alte Links dürfen auch nach „Wieder öffnen" nicht mehr funktionieren.
      await deleteAllViewLinks(tx, id);
    }
    // Ein Einzeleinsatz ist sein Einsatz: dessen Abschluss bzw.
    // Wiedereröffnung ist der einzige Eintrag im ETB.
    if (frameOperation.kind === "single") {
      if (change.to === "active") {
        const [only] = await listIncidents(tx, id);
        if (only) {
          await reopenLocked(tx, await lockIncident(tx, only.id), change.actor);
        }
      }
      return;
    }
    await appendEntry(tx, {
      frameOperationId: id,
      text: change.text,
      type: change.type,
      author: null,
      route: NO_ROUTE,
    });
  });
}
