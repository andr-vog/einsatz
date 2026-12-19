import {
  conflictState,
  START_CONFLICTS_CHANGED,
  type StartConflict,
  type StartDecisions,
} from "@/frame-operations/start-conflict";
import { functionLabel } from "@/helfer/assignment-functions";
import { incidentName } from "@/incidents/incident";
import { NO_ROUTE } from "@/journal/entry-route";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { carryCrew, endOpenAssignment } from "@/server/helfer/assignments";
import { helferDisplayName } from "@/server/helfer/helfer-names";
import { closeLocked, lockOpenIncidents } from "@/server/incidents/incidents";
import { appendEntry } from "@/server/journal/journal";
import { listSections } from "@/server/sections/sections";
import { listStations } from "@/server/strength/stations";
import { assertUuid, ValidationError } from "@/server/validation";
import {
  listFrameOperationVehicles,
  lockDeployedVehicle,
  releaseLocked,
  returnToPoolLocked,
} from "@/server/vehicles/frame-operation-vehicles";
import {
  endViewLinkConnectionsOf,
  revokeAllViewLinks,
} from "@/server/viewlinks/view-links";
import { formatStrength } from "@/strength/strength";
import {
  getFrameOperation,
  lockFrameOperation,
  lockOpenFrameOperation,
} from "./frame-operations";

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
  decisions: StartDecisions = { takeOver: [], leave: [] },
): Promise<string[]> {
  assertUuid(id);
  return db.transaction(async (tx) => {
    if ((await lockFrameOperation(tx, id)) !== "planned") return [];
    const others = await settleStartConflicts(tx, id, decisions, actor);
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
    return others;
  });
}

export {
  conflictState,
  START_CONFLICTS_CHANGED,
  type StartConflict,
  type StartDecisions,
} from "@/frame-operations/start-conflict";

/** Was vor dem „Dienst eröffnen“ zu entscheiden ist, Fahrzeuge zuerst. */
export async function listStartConflicts(
  db: Queryable,
  id: string,
): Promise<StartConflict[]> {
  assertUuid(id);
  return (await startConflictRows(db, id)).map((c) => c.conflict);
}

interface ConflictRow {
  conflict: StartConflict;
  /** Bei einem Fahrzeug: das eingesetzte im laufenden Rahmeneinsatz. */
  otherVehicleId: string | null;
  otherFrameOperationId: string;
}

async function startConflictRows(
  db: Queryable,
  id: string,
): Promise<ConflictRow[]> {
  const { rows: vehicles } = await db.query<{
    id: string;
    call_sign: string;
    other_id: string;
    other_frame_operation_id: string;
    elsewhere: string;
    status: number;
    incident_number: number | null;
  }>(
    `SELECT n.id, n.call_sign, e.id AS other_id,
            e.frame_operation_id AS other_frame_operation_id, f.name AS elsewhere,
            e.status, i.number AS incident_number
       FROM frame_operation_vehicles n
       JOIN frame_operation_vehicles e
         ON e.vehicle_id = n.vehicle_id AND e.released_at IS NULL
        AND e.frame_operation_id <> n.frame_operation_id
       JOIN frame_operations f ON f.id = e.frame_operation_id AND f.status = 'active'
       LEFT JOIN incidents i ON i.id = e.incident_id
      WHERE n.frame_operation_id = $1 AND n.released_at IS NULL
      ORDER BY lower(n.call_sign)`,
    [id],
  );
  const { rows: people } = await db.query<{
    user_id: string;
    username: string;
    first_name: string | null;
    last_name: string | null;
    abbreviation: string | null;
    other_frame_operation_id: string;
    elsewhere: string;
    place: "fuehrung" | "fahrzeug" | "stelle";
    place_name: string | null;
    function: Parameters<typeof functionLabel>[0];
  }>(
    `SELECT u.id AS user_id, u.username, u.first_name, u.last_name, o.abbreviation,
            e.frame_operation_id AS other_frame_operation_id, f.name AS elsewhere,
            e.place, COALESCE(v.call_sign, s.name) AS place_name, e.function
       FROM assignments n
       JOIN assignments e
         ON e.user_id = n.user_id AND e.ended_at IS NULL
        AND e.frame_operation_id <> n.frame_operation_id
       JOIN frame_operations f ON f.id = e.frame_operation_id AND f.status = 'active'
       JOIN users u ON u.id = n.user_id
       LEFT JOIN organizational_units o ON o.id = u.organizational_unit_id
       LEFT JOIN frame_operation_vehicles v ON v.id = e.frame_operation_vehicle_id
       LEFT JOIN stations s ON s.id = e.station_id
      WHERE n.frame_operation_id = $1 AND n.ended_at IS NULL
      ORDER BY lower(u.last_name), lower(u.first_name), u.username`,
    [id],
  );
  const crews = new Map<string, string[]>();
  for (const v of vehicles) {
    crews.set(v.id, await crewGoingAlong(db, v.other_id, id));
  }
  return [
    ...vehicles.map((v) => ({
      conflict: {
        id: v.id,
        kind: "fahrzeug" as const,
        name: v.call_sign,
        elsewhere: v.elsewhere,
        detail:
          v.incident_number === null
            ? `Status ${v.status}`
            : `Status ${v.status}, ${incidentName(v.incident_number)}`,
        crew: crews.get(v.id) ?? [],
      },
      otherVehicleId: v.other_id,
      otherFrameOperationId: v.other_frame_operation_id,
    })),
    ...people.map((p) => ({
      conflict: {
        id: p.user_id,
        kind: "helfer" as const,
        name:
          p.first_name && p.last_name
            ? helferDisplayName({
                firstName: p.first_name,
                lastName: p.last_name,
                abbreviation: p.abbreviation,
              })
            : p.username,
        elsewhere: p.elsewhere,
        detail: `${p.place === "fuehrung" ? "Führung" : p.place_name}, ${functionLabel(p.function)}`,
      },
      otherVehicleId: null,
      otherFrameOperationId: p.other_frame_operation_id,
    })),
  ];
}

/**
 * Wer auf dem Fahrzeug im laufenden Rahmeneinsatz eingeteilt ist und mit ihm
 * mitgeht: alle außer denen, die im neuen schon eingeteilt sind (wie
 * `carryCrew`).
 */
async function crewGoingAlong(
  db: Queryable,
  otherVehicleId: string,
  id: string,
): Promise<string[]> {
  const { rows } = await db.query<{
    username: string;
    first_name: string | null;
    last_name: string | null;
    abbreviation: string | null;
  }>(
    `SELECT u.username, u.first_name, u.last_name, o.abbreviation
       FROM assignments a
       JOIN users u ON u.id = a.user_id
       LEFT JOIN organizational_units o ON o.id = u.organizational_unit_id
      WHERE a.frame_operation_vehicle_id = $1 AND a.ended_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM assignments n
                         WHERE n.user_id = a.user_id AND n.ended_at IS NULL
                           AND n.frame_operation_id = $2)
      ORDER BY a.started_at`,
    [otherVehicleId, id],
  );
  return rows.map((p) =>
    p.first_name && p.last_name
      ? helferDisplayName({
          firstName: p.first_name,
          lastName: p.last_name,
          abbreviation: p.abbreviation,
        })
      : p.username,
  );
}

/**
 * Die laufenden Rahmeneinsätze, in denen ein Fahrzeug oder ein Helfer der
 * Vorbereitung `id` noch steckt, nach ID geordnet (gleiche Sperrfolge).
 */
async function otherRunningFrameOperations(
  tx: Queryable,
  id: string,
): Promise<string[]> {
  const { rows } = await tx.query<{ id: string }>(
    `SELECT DISTINCT f.id
       FROM frame_operations f
      WHERE f.status = 'active' AND f.id <> $1
        AND (EXISTS (SELECT 1 FROM frame_operation_vehicles n
                       JOIN frame_operation_vehicles e
                         ON e.vehicle_id = n.vehicle_id AND e.released_at IS NULL
                      WHERE n.frame_operation_id = $1 AND n.released_at IS NULL
                        AND e.frame_operation_id = f.id)
          OR EXISTS (SELECT 1 FROM assignments n
                       JOIN assignments e
                         ON e.user_id = n.user_id AND e.ended_at IS NULL
                      WHERE n.frame_operation_id = $1 AND n.ended_at IS NULL
                        AND e.frame_operation_id = f.id))
      ORDER BY f.id`,
    [id],
  );
  return rows.map((r) => r.id);
}

/**
 * Setzt die Entscheidungen vor dem „Dienst eröffnen“ um: Übernommenes kommt
 * aus dem laufenden Rahmeneinsatz heraus (ein Fahrzeug zuvor aus seinem
 * Einsatz zurück in den Pool), alles andere aus der Vorbereitung. Fehlt eine
 * Entscheidung oder hat sich Übernommenes seit dem Dialog geändert, öffnet
 * sich nichts. Liefert die laufenden Rahmeneinsätze, aus denen etwas
 * übernommen wurde: Sie haben sich mit geändert.
 */
async function settleStartConflicts(
  tx: Queryable,
  id: string,
  decisions: StartDecisions,
  actor: string,
): Promise<string[]> {
  // Erst die laufenden Rahmeneinsätze sperren, aus denen etwas kommt, dann
  // lesen und mit dem Dialog vergleichen: Eine Änderung dort (Status,
  // Einsatz, Besatzung) läuft unter derselben Sperre und ist so entweder
  // schon im Vergleich oder wartet, bis die Übernahme durch ist.
  for (const other of await otherRunningFrameOperations(tx, id)) {
    await lockOpenFrameOperation(tx, other);
  }
  const conflicts = await startConflictRows(tx, id);
  const name = (await getFrameOperation(tx, id))?.name ?? "";
  for (const { conflict } of conflicts) {
    if (
      !decisions.takeOver.includes(conflict.id) &&
      !decisions.leave.includes(conflict.id)
    ) {
      throw new ValidationError(
        `Für „${conflict.name}“ fehlt die Entscheidung, ob übernommen wird.`,
      );
    }
    if (
      decisions.seen &&
      decisions.takeOver.includes(conflict.id) &&
      decisions.seen[conflict.id] !== conflictState(conflict)
    ) {
      throw new ValidationError(START_CONFLICTS_CHANGED);
    }
  }
  const others = new Set<string>();
  for (const row of conflicts) {
    const { conflict } = row;
    const takeOver = decisions.takeOver.includes(conflict.id);
    if (conflict.kind === "fahrzeug") {
      const vehicle = await lockDeployedVehicle(
        tx,
        takeOver ? (row.otherVehicleId as string) : conflict.id,
      );
      if (takeOver && vehicle.incidentId) {
        await returnToPoolLocked(tx, vehicle, actor);
      }
      if (takeOver) {
        await carryCrew(tx, {
          fromVehicleId: vehicle.id,
          toFrameOperationId: id,
          toVehicleId: conflict.id,
          actor,
          except: decisions.leave,
        });
      }
      await releaseLocked(
        tx,
        { ...vehicle, incidentId: null },
        actor,
        takeOver
          ? { journalText: `${conflict.name} an „${name}“ übergeben` }
          : { journal: false },
      );
      await appendLogEntry(tx, {
        frameOperationId: takeOver ? row.otherFrameOperationId : id,
        kind: "fahrzeug-herausgelöst",
        actor,
        text: takeOver
          ? `${conflict.name} an „${name}“ übergeben`
          : `${conflict.name} bleibt in „${conflict.elsewhere}“, nicht übernommen`,
      });
    } else {
      await endOpenAssignment(
        tx,
        takeOver ? row.otherFrameOperationId : id,
        conflict.id,
        actor,
      );
    }
    if (takeOver) others.add(row.otherFrameOperationId);
  }
  return [...others];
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
