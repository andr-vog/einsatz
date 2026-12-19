import { randomUUID } from "node:crypto";
import { incidentName } from "@/incidents/incident";
import { NO_ROUTE } from "@/journal/entry-route";
import type { JournalEntryType } from "@/journal/entry-type";
import type { SymbolComposition } from "@/map/composition";
import type { SymbolVehicle } from "@/map/symbol-label";
import type { Crew } from "@/masterdata/master-data";
import type { Db, Queryable } from "@/server/db/db";
import { isUniqueViolation } from "@/server/db/db";
import {
  appendLogEntry,
  type FrameOperationLogKind,
} from "@/server/frame-operation-log/frame-operation-log";
import { frameOperationOfVehicle } from "@/server/frame-operations/frame-operation-of";
import {
  frameOperationKind,
  lockFrameOperation,
  lockOpenFrameOperation,
} from "@/server/frame-operations/frame-operations";
import { appendEntry } from "@/server/journal/journal";
import {
  assertComposition,
  createMapSymbol,
  symbolName,
} from "@/server/mapsymbols/map-symbols";
import { requireCrew } from "@/server/masterdata/vehicles";
import { crewOf, queuePush } from "@/server/push/push";
import { closeOpenStay } from "@/server/staging/stay-close";
import {
  assertObject,
  assertUuid,
  trimmedText,
  ValidationError,
} from "@/server/validation";
import { formatStrength } from "@/strength/strength";
import {
  fmsStatusText,
  isFmsStatus,
  isSpeechRequest,
  speechRequestText,
} from "@/vehicles/fms";
import { vehicleSymbolComposition } from "@/vehicles/vehicle-symbol";

/**
 * Ein Fahrzeug, eingesetzt in einen Rahmeneinsatz (Backlog 06): aus den
 * Stammdaten oder, ohne `vehicleId`, ein Fremdfahrzeug aus einem
 * Bereitstellungsraum (Spezifikation 19).
 */
export interface FrameOperationVehicle {
  id: string;
  frameOperationId: string;
  vehicleId: string | null;
  callSign: string;
  vehicleType: string;
  organizationalUnitName: string | null;
  composition: SymbolComposition | null;
  crew: Crew;
  status: number;
  statusChangedAt: Date;
  speechRequest: number | null;
  speechRequestedAt: Date | null;
  mapSymbolId: string | null;
  /** Der offene Einsatz, dem es zugewiesen ist; ohne ist es im Pool. */
  incidentId: string | null;
  deployedAt: Date;
}

interface Row {
  id: string;
  frame_operation_id: string;
  vehicle_id: string | null;
  call_sign: string;
  vehicle_type: string;
  organizational_unit_name: string | null;
  composition: SymbolComposition | null;
  leaders: number;
  sub_leaders: number;
  crew: number;
  status: number;
  status_changed_at: string | Date;
  speech_request: number | null;
  speech_requested_at: string | Date | null;
  map_symbol_id: string | null;
  incident_id: string | null;
  deployed_at: string | Date;
}

const toFrameOperationVehicle = (row: Row): FrameOperationVehicle => ({
  id: row.id,
  frameOperationId: row.frame_operation_id,
  vehicleId: row.vehicle_id,
  callSign: row.call_sign,
  vehicleType: row.vehicle_type,
  organizationalUnitName: row.organizational_unit_name,
  composition: row.composition,
  crew: { leaders: row.leaders, subLeaders: row.sub_leaders, crew: row.crew },
  status: row.status,
  statusChangedAt: new Date(row.status_changed_at),
  speechRequest: row.speech_request,
  speechRequestedAt: row.speech_requested_at
    ? new Date(row.speech_requested_at)
    : null,
  mapSymbolId: row.map_symbol_id,
  incidentId: row.incident_id,
  deployedAt: new Date(row.deployed_at),
});

const COLUMNS = `id, frame_operation_id, vehicle_id, call_sign, vehicle_type,
  organizational_unit_name, composition, leaders, sub_leaders, crew, status,
  status_changed_at, speech_request, speech_requested_at, map_symbol_id,
  incident_id, deployed_at`;

/** Ein aktives Fahrzeug der Stammdaten, das sich einsetzen lässt. */
export interface DeployableVehicle {
  id: string;
  callSign: string;
  vehicleType: string;
  organizationalUnitName: string | null;
  /**
   * Andere offene Rahmeneinsätze (aktiv oder in Vorbereitung), in denen es
   * eingesetzt ist.
   */
  deployedIn: string[];
  /**
   * Ob es sich hier nicht einsetzen lässt: Dieser Rahmeneinsatz läuft, und
   * das Fahrzeug steckt in einem anderen laufenden. In einer Vorbereitung
   * geht es; beim „Dienst eröffnen“ fällt die Entscheidung.
   */
  blocked: boolean;
}

/** Die aktiven Fahrzeuge, die in diesem Rahmeneinsatz nicht eingesetzt sind. */
export async function listDeployableVehicles(
  db: Queryable,
  frameOperationId: string,
): Promise<DeployableVehicle[]> {
  assertUuid(frameOperationId);
  const { rows } = await db.query<{
    id: string;
    call_sign: string;
    vehicle_type: string;
    unit_name: string | null;
    deployed_in: string[];
    blocked: boolean;
  }>(
    `SELECT v.id, v.call_sign, v.vehicle_type, u.name AS unit_name,
            ARRAY(SELECT o.name FROM frame_operation_vehicles e
                    JOIN frame_operations o ON o.id = e.frame_operation_id
                   WHERE e.vehicle_id = v.id AND e.released_at IS NULL
                     AND e.frame_operation_id <> $1 AND o.status <> 'closed'
                   ORDER BY o.name) AS deployed_in,
            EXISTS (SELECT 1 FROM frame_operations t
                     WHERE t.id = $1 AND t.status = 'active')
              AND EXISTS (SELECT 1 FROM frame_operation_vehicles e
                            JOIN frame_operations o ON o.id = e.frame_operation_id
                           WHERE e.vehicle_id = v.id AND e.released_at IS NULL
                             AND e.frame_operation_id <> $1
                             AND o.status = 'active') AS blocked
       FROM vehicles v
       LEFT JOIN organizational_units u ON u.id = v.organizational_unit_id
      WHERE v.active
        AND NOT EXISTS (
          SELECT 1 FROM frame_operation_vehicles d
           WHERE d.vehicle_id = v.id AND d.frame_operation_id = $1
             AND d.released_at IS NULL)
      ORDER BY lower(v.call_sign), v.id`,
    [frameOperationId],
  );
  return rows.map((row) => ({
    id: row.id,
    callSign: row.call_sign,
    vehicleType: row.vehicle_type,
    organizationalUnitName: row.unit_name,
    deployedIn: row.deployed_in,
    blocked: row.blocked,
  }));
}

/** Die eingesetzten Fahrzeuge eines Rahmeneinsatzes, nach Funkrufname. */
export async function listFrameOperationVehicles(
  db: Queryable,
  frameOperationId: string,
): Promise<FrameOperationVehicle[]> {
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM frame_operation_vehicles
      WHERE frame_operation_id = $1 AND released_at IS NULL
      ORDER BY lower(call_sign), id`,
    [frameOperationId],
  );
  return rows.map(toFrameOperationVehicle);
}

/**
 * Status und Sprechwunsch der eingesetzten Fahrzeuge je verknüpftem
 * Kartenzeichen, für das Label auf der Karte.
 */
export async function listSymbolVehicles(
  db: Queryable,
  frameOperationId: string,
): Promise<Map<string, SymbolVehicle>> {
  const { rows } = await db.query<{
    map_symbol_id: string;
    status: number;
    speech_request: number | null;
  }>(
    `SELECT map_symbol_id, status, speech_request FROM frame_operation_vehicles
      WHERE frame_operation_id = $1 AND released_at IS NULL
        AND map_symbol_id IS NOT NULL`,
    [frameOperationId],
  );
  return new Map(
    rows.map((r) => [
      r.map_symbol_id,
      { status: r.status, speechRequest: r.speech_request },
    ]),
  );
}

/**
 * Setzt ein aktives Fahrzeug der Stammdaten in einen offenen Rahmeneinsatz ein:
 * Funkrufname, Typ, Gliederung und Zeichen werden übernommen, die Besatzung
 * mit der Standardbesatzung vorbelegt, der Status ist 2. Steht im ETB und im
 * technischen Einsatzprotokoll.
 */
export async function deployVehicle(
  db: Db,
  input: { frameOperationId: string; vehicleId: string; actor: string },
): Promise<FrameOperationVehicle> {
  assertUuid(input.frameOperationId);
  assertUuid(input.vehicleId);
  try {
    return await db.transaction((tx) => deployIn(tx, input));
  } catch (error) {
    // Hat ein gleichzeitiger Aufruf dasselbe Fahrzeug zuerst eingesetzt,
    // greift der eindeutige Index.
    if (isUniqueViolation(error))
      throw await deployConflict(db, input.vehicleId);
    throw error;
  }
}

/**
 * Das Einsetzen in der Transaktion des Aufrufers, siehe {@link deployVehicle}.
 * Mit `journal: false` nur ins technische Protokoll, etwa wenn die Annahme im
 * Bereitstellungsraum selbst ins ETB schreibt.
 */
export async function deployIn(
  tx: Queryable,
  input: { frameOperationId: string; vehicleId: string; actor: string },
  options: { journal?: boolean } = {},
): Promise<FrameOperationVehicle> {
  const status = await lockOpenFrameOperation(tx, input.frameOperationId);
  const { rows: source } = await tx.query<{
    call_sign: string;
    vehicle_type: string;
    unit_name: string | null;
    composition: SymbolComposition | null;
    default_leaders: number;
    default_sub_leaders: number;
    default_crew: number;
  }>(
    `SELECT v.call_sign, v.vehicle_type, u.name AS unit_name, v.composition,
            v.default_leaders, v.default_sub_leaders, v.default_crew
       FROM vehicles v
       LEFT JOIN organizational_units u ON u.id = v.organizational_unit_id
      WHERE v.id = $1 AND v.active`,
    [input.vehicleId],
  );
  const vehicle = source[0];
  if (!vehicle) {
    throw new ValidationError("Fahrzeug nicht gefunden oder deaktiviert.");
  }
  const { rows: taken } = await tx.query(
    `SELECT 1 FROM frame_operation_vehicles
      WHERE frame_operation_id = $1 AND vehicle_id = $2 AND released_at IS NULL`,
    [input.frameOperationId, input.vehicleId],
  );
  if (taken[0]) throw alreadyDeployed(vehicle.call_sign);
  // Ein Fahrzeug ist höchstens in einem laufenden Rahmeneinsatz eingesetzt
  // (Andreas, 08./09.12.2026); vorbereiten lässt es sich trotzdem, beim
  // „Dienst eröffnen“ fällt die Entscheidung. Die Datenbank hält das auch
  // (Migrationen 095, 096).
  const { rows: elsewhere } = await tx.query<{ name: string }>(
    `SELECT o.name FROM frame_operation_vehicles e
       JOIN frame_operations o ON o.id = e.frame_operation_id
      WHERE e.vehicle_id = $2 AND e.released_at IS NULL
        AND e.frame_operation_id <> $1 AND o.status = 'active'
      LIMIT 1`,
    [input.frameOperationId, input.vehicleId],
  );
  if (status === "active" && elsewhere[0]) {
    throw new ValidationError(
      `Das Fahrzeug „${vehicle.call_sign}“ ist bereits in „${elsewhere[0].name}“ eingesetzt. Erst dort herauslösen.`,
    );
  }
  const { rows } = await tx.query<Row>(
    `INSERT INTO frame_operation_vehicles (id, frame_operation_id, vehicle_id, call_sign,
       vehicle_type, organizational_unit_name, composition, leaders,
       sub_leaders, crew)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING ${COLUMNS}`,
    [
      randomUUID(),
      input.frameOperationId,
      input.vehicleId,
      vehicle.call_sign,
      vehicle.vehicle_type,
      vehicle.unit_name,
      vehicle.composition && JSON.stringify(vehicle.composition),
      vehicle.default_leaders,
      vehicle.default_sub_leaders,
      vehicle.default_crew,
    ],
  );
  const deployed = toFrameOperationVehicle(rows[0]);
  await record(
    tx,
    deployed,
    input.actor,
    {
      journal: ["fahrzeug-eingesetzt", `${deployed.callSign} eingesetzt`],
      log: [
        "fahrzeug-eingesetzt",
        `Fahrzeug „${deployed.callSign}“ (${deployed.vehicleType}) eingesetzt, ` +
          `Besatzung ${formatStrength(deployed.crew)}, Status ${deployed.status}`,
      ],
    },
    options.journal === false ? null : rahmenEtb(deployed),
  );
  return deployed;
}

/** Was ein Fremdfahrzeug mitbringt: alles, was sonst die Stammdaten liefern. */
export interface ForeignVehicleInput {
  callSign: string;
  vehicleType: string;
  organizationalUnitName: string | null;
  composition: SymbolComposition | null;
  crew: Crew;
}

/**
 * Setzt ein Fremdfahrzeug ohne Stammdaten ein (Spezifikation 19), mit Status
 * 2 in den Pool. Ohne `journal: true` nur ins technische Protokoll; die
 * Annahme im Bereitstellungsraum schreibt selbst ins ETB. Der Rahmeneinsatz
 * ist vom Aufrufer gesperrt, der Funkrufname noch frei.
 */
export async function deployForeignVehicle(
  tx: Queryable,
  input: Omit<ForeignVehicleInput, "composition"> & {
    composition?: SymbolComposition | null;
    frameOperationId: string;
    actor: string;
  },
  options: { journal?: boolean } = {},
): Promise<FrameOperationVehicle> {
  const { rows } = await tx.query<Row>(
    `INSERT INTO frame_operation_vehicles (id, frame_operation_id, vehicle_id,
       call_sign, vehicle_type, organizational_unit_name, composition, leaders,
       sub_leaders, crew)
     VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9)
     RETURNING ${COLUMNS}`,
    [
      randomUUID(),
      input.frameOperationId,
      input.callSign,
      input.vehicleType,
      input.organizationalUnitName,
      input.composition ? JSON.stringify(input.composition) : null,
      input.crew.leaders,
      input.crew.subLeaders,
      input.crew.crew,
    ],
  );
  const deployed = toFrameOperationVehicle(rows[0]);
  const described = [deployed.vehicleType, deployed.organizationalUnitName]
    .filter(Boolean)
    .join(", ");
  await record(
    tx,
    deployed,
    input.actor,
    {
      journal: [
        "fahrzeug-eingesetzt",
        `${deployed.callSign} (${described}) als Fremdfahrzeug eingesetzt`,
      ],
      log: [
        "fahrzeug-eingesetzt",
        `Fremdfahrzeug „${deployed.callSign}“ (${deployed.vehicleType}) eingesetzt, ` +
          `Besatzung ${formatStrength(deployed.crew)}, Status ${deployed.status}`,
      ],
    },
    options.journal ? rahmenEtb(deployed) : null,
  );
  return deployed;
}

function requireForeignVehicle(raw: unknown): ForeignVehicleInput {
  assertObject(raw, "Ungültiges Fremdfahrzeug.");
  const text = (value: unknown, field: string, max: number) =>
    value === null || value === undefined ? "" : trimmedText(value, field, max);
  const callSign = text(raw.callSign, "Der Funkrufname", 100);
  if (!callSign) throw new ValidationError("Der Funkrufname fehlt.");
  const vehicleType = text(raw.vehicleType, "Die Fahrzeugart", 100);
  if (!vehicleType) throw new ValidationError("Die Fahrzeugart fehlt.");
  const composition = (raw.composition ?? null) as SymbolComposition | null;
  if (composition !== null) assertComposition(composition);
  return {
    callSign,
    vehicleType,
    organizationalUnitName:
      text(raw.organizationalUnitName, "Die Gliederung", 200) || null,
    composition,
    crew: requireCrew(raw.crew),
  };
}

/**
 * „Fremdfahrzeug einsetzen“: ein Fahrzeug anderer Einheiten oder
 * Organisationen nur für diesen Rahmeneinsatz, ohne Eintrag in den
 * Stammdaten. Danach wie jedes eingesetzte Fahrzeug nutzbar; im Einzeleinsatz
 * gleich seinem einzigen Einsatz zugewiesen. Steht im ETB des Rahmeneinsatzes
 * und im technischen Einsatzprotokoll; herausgelöst bleibt die Zeile stehen.
 */
export async function deployForeignVehicleDirect(
  db: Db,
  input: { frameOperationId: string; vehicle: unknown; actor: string },
): Promise<FrameOperationVehicle> {
  assertUuid(input.frameOperationId);
  const vehicle = requireForeignVehicle(input.vehicle);
  const taken = () => alreadyDeployed(vehicle.callSign);
  try {
    return await db.transaction(async (tx) => {
      await lockOpenFrameOperation(tx, input.frameOperationId);
      if (
        await lockDeployedByCallSign(
          tx,
          input.frameOperationId,
          vehicle.callSign,
        )
      ) {
        throw taken();
      }
      const { rows: known } = await tx.query(
        "SELECT 1 FROM vehicles WHERE lower(call_sign) = lower($1) AND active",
        [vehicle.callSign],
      );
      if (known[0]) {
        throw new ValidationError(
          `„${vehicle.callSign}“ steht in den Stammdaten – bitte über „Fahrzeug einsetzen“ wählen.`,
        );
      }
      const deployed = await deployForeignVehicle(
        tx,
        {
          ...vehicle,
          frameOperationId: input.frameOperationId,
          actor: input.actor,
        },
        { journal: true },
      );
      if ((await frameOperationKind(tx, input.frameOperationId)) !== "single") {
        return deployed;
      }
      const { rows } = await tx.query<{ id: string }>(
        `SELECT id FROM incidents WHERE frame_operation_id = $1
          ORDER BY number LIMIT 1`,
        [input.frameOperationId],
      );
      return assignLocked(tx, deployed, rows[0].id, input.actor);
    });
  } catch (error) {
    // Ein gleichzeitiger Aufruf mit demselben Funkrufnamen war schneller.
    if (isUniqueViolation(error)) throw taken();
    throw error;
  }
}

/** Das eingesetzte Fahrzeug mit diesem Funkrufnamen, gesperrt; sonst `null`. */
export async function lockDeployedByCallSign(
  tx: Queryable,
  frameOperationId: string,
  callSign: string,
): Promise<FrameOperationVehicle | null> {
  const { rows } = await tx.query<Row>(
    `SELECT ${COLUMNS} FROM frame_operation_vehicles
      WHERE frame_operation_id = $1 AND lower(call_sign) = lower($2)
        AND released_at IS NULL
      FOR UPDATE`,
    [frameOperationId, callSign],
  );
  return rows[0] ? toFrameOperationVehicle(rows[0]) : null;
}

/** Ändert die Besatzung eines gesperrten Fahrzeugs; nur ins technische Protokoll. */
export async function setCrewLocked(
  tx: Queryable,
  vehicle: FrameOperationVehicle,
  crew: Crew,
  actor: string,
): Promise<void> {
  const before = formatStrength(vehicle.crew);
  const after = formatStrength(crew);
  if (before === after) return;
  await tx.query(
    `UPDATE frame_operation_vehicles SET leaders = $2, sub_leaders = $3, crew = $4
      WHERE id = $1`,
    [vehicle.id, crew.leaders, crew.subLeaders, crew.crew],
  );
  await appendLogEntry(tx, {
    frameOperationId: vehicle.frameOperationId,
    kind: "besatzung-geändert",
    actor,
    text: `Fahrzeug „${vehicle.callSign}“: Besatzung ${before} → ${after}`,
  });
}

/** Hat ein gleichzeitiger Aufruf dasselbe Fahrzeug zuerst eingesetzt. */
async function deployConflict(db: Db, vehicleId: string) {
  const { rows } = await db.query<{ call_sign: string }>(
    "SELECT call_sign FROM vehicles WHERE id = $1",
    [vehicleId],
  );
  return alreadyDeployed(rows[0]?.call_sign ?? "");
}

const alreadyDeployed = (callSign: string) =>
  new ValidationError(`Das Fahrzeug „${callSign}“ ist bereits eingesetzt.`);

/**
 * Löst ein eingesetztes Fahrzeug aus seinem offenen Rahmeneinsatz heraus; gelöscht
 * wird nichts. Steht im ETB und im technischen Einsatzprotokoll. Liefert den
 * Rahmeneinsatz.
 */
export async function releaseVehicle(
  db: Db,
  input: { id: string; actor: string },
): Promise<string> {
  return db.transaction(async (tx) => {
    const vehicle = await lockDeployedVehicle(tx, input.id);
    if (vehicle.incidentId) {
      const number = await incidentNumber(tx, vehicle.incidentId);
      throw new ValidationError(
        `„${vehicle.callSign}“ ist ${incidentName(number)} zugewiesen – erst zurück in den Pool.`,
      );
    }
    await releaseLocked(tx, vehicle, input.actor);
    return vehicle.frameOperationId;
  });
}

export async function releaseLocked(
  tx: Queryable,
  vehicle: FrameOperationVehicle,
  actor: string,
  /** `journal: false` ohne ETB-Eintrag; `journalText` statt „… herausgelöst“. */
  options: { journal?: boolean; journalText?: string } = {},
): Promise<void> {
  // Herauslösen aus einem Bereitstellungsraum heraus ist dessen Abgang.
  await closeOpenStay(tx, {
    vehicle,
    departure: { kind: "entlassen" },
    actor,
  });
  await tx.query(
    "UPDATE frame_operation_vehicles SET released_at = clock_timestamp() WHERE id = $1",
    [vehicle.id],
  );
  // Wer darauf eingeteilt war, ist es nicht mehr, bleibt aber anwesend.
  const ended = await tx.query(
    `UPDATE assignments SET ended_at = clock_timestamp(), ended_by = $2
      WHERE frame_operation_vehicle_id = $1 AND ended_at IS NULL
      RETURNING id`,
    [vehicle.id, actor],
  );
  if (ended.rows.length > 0) {
    await appendLogEntry(tx, {
      frameOperationId: vehicle.frameOperationId,
      kind: "einteilung-beendet",
      actor,
      text: `Einteilung auf „${vehicle.callSign}“ beendet (${ended.rows.length} ${ended.rows.length === 1 ? "Person" : "Personen"})`,
    });
  }
  await record(
    tx,
    vehicle,
    actor,
    {
      journal: [
        "fahrzeug-herausgelöst",
        options.journalText ?? `${vehicle.callSign} herausgelöst`,
      ],
      log: [
        "fahrzeug-herausgelöst",
        `Fahrzeug „${vehicle.callSign}“ herausgelöst`,
      ],
    },
    options.journal === false ? null : rahmenEtb(vehicle),
  );
}

/** Warum es „Fahrzeug hinzufügen“ und „Entfernen“ nur im Einzeleinsatz gibt. */
const ONLY_IN_SINGLE = "Nur in einem Einzeleinsatz.";

/**
 * „Fahrzeug hinzufügen“ im Einzeleinsatz: setzt ein Fahrzeug ein und weist es
 * seinem einzigen Einsatz zu, in einer Transaktion.
 */
export async function addVehicleToSingleIncident(
  db: Db,
  input: { frameOperationId: string; vehicleId: string; actor: string },
): Promise<FrameOperationVehicle> {
  assertUuid(input.frameOperationId);
  assertUuid(input.vehicleId);
  try {
    return await db.transaction(async (tx) => {
      await lockOpenFrameOperation(tx, input.frameOperationId);
      if ((await frameOperationKind(tx, input.frameOperationId)) !== "single") {
        throw new ValidationError(ONLY_IN_SINGLE);
      }
      const { rows } = await tx.query<{ id: string }>(
        `SELECT id FROM incidents WHERE frame_operation_id = $1
          ORDER BY number LIMIT 1`,
        [input.frameOperationId],
      );
      const deployed = await deployIn(tx, input);
      return assignLocked(tx, deployed, rows[0].id, input.actor);
    });
  } catch (error) {
    if (isUniqueViolation(error))
      throw await deployConflict(db, input.vehicleId);
    throw error;
  }
}

/**
 * „Entfernen“ im Einzeleinsatz: holt das Fahrzeug aus seinem Einsatz zurück
 * und löst es heraus, in einer Transaktion. Liefert den Rahmeneinsatz.
 */
export async function removeVehicleFromSingleIncident(
  db: Db,
  input: { id: string; actor: string },
): Promise<string> {
  return db.transaction(async (tx) => {
    const vehicle = await lockDeployedVehicle(tx, input.id);
    if ((await frameOperationKind(tx, vehicle.frameOperationId)) !== "single") {
      throw new ValidationError(ONLY_IN_SINGLE);
    }
    if (vehicle.incidentId) {
      await logReturn(tx, vehicle, input.actor);
      await tx.query(
        "UPDATE frame_operation_vehicles SET incident_id = NULL WHERE id = $1",
        [vehicle.id],
      );
    }
    await releaseLocked(tx, vehicle, input.actor);
    return vehicle.frameOperationId;
  });
}

/** Ein ETB: das des Rahmeneinsatzes (`incidentId` null) oder das eines Einsatzes. */
export interface JournalTarget {
  frameOperationId: string;
  incidentId: string | null;
}

const rahmenEtb = (vehicle: FrameOperationVehicle): JournalTarget => ({
  frameOperationId: vehicle.frameOperationId,
  incidentId: null,
});

/**
 * In welches ETB ein Statuswechsel oder Sprechwunsch des Fahrzeugs gehört:
 * das des Einsatzes, dem es zugewiesen ist, für ein Fahrzeug im Pool keines
 * (`null`). Ins technische Protokoll des Rahmeneinsatzes geht jeder Wechsel.
 * Statuswechsel aus der Zeit vor den Einsätzen bleiben im ETB des
 * Rahmeneinsatzes stehen.
 */
export function statusJournalTarget(
  vehicle: FrameOperationVehicle,
): JournalTarget | null {
  return vehicle.incidentId
    ? {
        frameOperationId: vehicle.frameOperationId,
        incidentId: vehicle.incidentId,
      }
    : null;
}

/**
 * Weist ein eingesetztes Fahrzeug aus dem Pool einem offenen Einsatz seines
 * Rahmeneinsatzes zu. Ist es schon einem anderen offenen Einsatz
 * zugewiesen, wechselt es direkt (Umdisponieren: Rückkehr in den Pool plus
 * Zuweisung). Beides steht nur im technischen Protokoll, nicht im ETB.
 */
export async function assignVehicle(
  db: Db,
  input: { id: string; incidentId: string; actor: string },
): Promise<FrameOperationVehicle> {
  assertUuid(input.incidentId);
  return db.transaction(async (tx) =>
    assignLocked(
      tx,
      await lockDeployedVehicle(tx, input.id),
      input.incidentId,
      input.actor,
    ),
  );
}

/** Die Zuweisung eines schon gesperrten Fahrzeugs, siehe {@link assignVehicle}. */
export async function assignLocked(
  tx: Queryable,
  vehicle: FrameOperationVehicle,
  incidentId: string,
  actor: string,
): Promise<FrameOperationVehicle> {
  const { rows: incidents } = await tx.query<{
    number: number;
    closed_at: Date | null;
  }>(
    `SELECT number, closed_at FROM incidents
      WHERE id = $1 AND frame_operation_id = $2 FOR UPDATE`,
    [incidentId, vehicle.frameOperationId],
  );
  const incident = incidents[0];
  if (!incident) throw new ValidationError("Einsatz nicht gefunden.");
  if (incident.closed_at) {
    throw new ValidationError(
      `${incidentName(incident.number)} ist abgeschlossen.`,
    );
  }
  if (vehicle.incidentId === incidentId) return vehicle;
  if (vehicle.incidentId) {
    await logReturn(tx, vehicle, actor);
  }
  const { rows } = await tx.query<Row>(
    `UPDATE frame_operation_vehicles SET incident_id = $2 WHERE id = $1
     RETURNING ${COLUMNS}`,
    [vehicle.id, incidentId],
  );
  await appendLogEntry(tx, {
    frameOperationId: vehicle.frameOperationId,
    kind: "fahrzeug-zugewiesen",
    actor: actor,
    text: `Fahrzeug „${vehicle.callSign}“ ${incidentName(incident.number)} zugewiesen`,
  });
  // Wer auf dem Fahrzeug eingeteilt ist und Benachrichtigungen eingeschaltet
  // hat, erfährt es auch auf dem Handy; ohne Stichwort und Adresse.
  await queuePush(tx, await crewOf(tx, vehicle.id), {
    title: `Neuer Einsatz für ${vehicle.callSign}`,
    body: `${incidentName(incident.number)} · mehr unter „Mein Dienst“`,
    url: "/h",
    tag: `einsatz-${vehicle.id}`,
    urgent: true,
  });
  // Aus einem Bereitstellungsraum heraus zugewiesen: der Abgang an den Einsatz.
  await closeOpenStay(tx, {
    vehicle,
    departure: {
      kind: "einsatz",
      incidentId,
      incidentNumber: incident.number,
    },
    actor,
  });
  return toFrameOperationVehicle(rows[0]);
}

/** Holt ein zugewiesenes Fahrzeug in den Pool zurück; nur im technischen Protokoll. */
export async function returnVehicleToPool(
  db: Db,
  input: { id: string; actor: string },
): Promise<string> {
  return db.transaction(async (tx) => {
    const vehicle = await lockDeployedVehicle(tx, input.id);
    if (!vehicle.incidentId) {
      throw new ValidationError("Das Fahrzeug ist keinem Einsatz zugewiesen.");
    }
    await returnToPoolLocked(tx, vehicle, input.actor);
    return vehicle.frameOperationId;
  });
}

/** Holt ein gesperrtes, zugewiesenes Fahrzeug in den Pool zurück. */
export async function returnToPoolLocked(
  tx: Queryable,
  vehicle: FrameOperationVehicle,
  actor: string,
): Promise<void> {
  await logReturn(tx, vehicle, actor);
  await tx.query(
    "UPDATE frame_operation_vehicles SET incident_id = NULL WHERE id = $1",
    [vehicle.id],
  );
}

async function logReturn(
  tx: Queryable,
  vehicle: FrameOperationVehicle,
  actor: string,
): Promise<void> {
  const number = await incidentNumber(tx, vehicle.incidentId as string);
  await appendLogEntry(tx, {
    frameOperationId: vehicle.frameOperationId,
    kind: "fahrzeug-zurück-im-pool",
    actor,
    text: `Fahrzeug „${vehicle.callSign}“ aus ${incidentName(number)} zurück im Pool`,
  });
}

async function incidentNumber(tx: Queryable, incidentId: string) {
  const { rows } = await tx.query<{ number: number }>(
    "SELECT number FROM incidents WHERE id = $1",
    [incidentId],
  );
  return rows[0].number;
}

/**
 * Ändert den FMS-Zustand. Steht mit dem bisherigen Zustand im ETB
 * ({@link statusJournalTarget}) und im technischen Einsatzprotokoll; bleibt
 * der Zustand gleich, geschieht nichts.
 */
export async function setVehicleStatus(
  db: Db,
  input: { id: string; status: number; actor: string },
): Promise<string> {
  if (!isFmsStatus(input.status)) {
    throw new ValidationError("Ungültiger Fahrzeugstatus.");
  }
  const status = input.status;
  return db.transaction(async (tx) => {
    const vehicle = await lockDeployedVehicle(tx, input.id);
    if (vehicle.status === status) return vehicle.frameOperationId;
    await tx.query(
      `UPDATE frame_operation_vehicles
          SET status = $2, status_changed_at = clock_timestamp()
        WHERE id = $1`,
      [vehicle.id, status],
    );
    const text = fmsStatusText(status);
    await record(
      tx,
      vehicle,
      input.actor,
      {
        journal: [
          "fahrzeugstatus",
          `Status ${vehicle.callSign}: ${status} – ${text} (vorher ${vehicle.status})`,
        ],
        log: [
          "fahrzeugstatus",
          `Fahrzeug „${vehicle.callSign}“: Status ${vehicle.status} → ${status} (${text})`,
        ],
      },
      statusJournalTarget(vehicle),
    );
    return vehicle.frameOperationId;
  });
}

/**
 * Hält einen Sprechwunsch (5) oder priorisierten Sprechwunsch (0) am
 * Fahrzeug fest; der Zustand bleibt. Ein priorisierter ersetzt einen
 * einfachen; ein einfacher bei offenem priorisierten wird mit einem Hinweis
 * abgelehnt; ein schon offener gleicher ändert nichts.
 */
export async function requestSpeech(
  db: Db,
  input: { id: string; request: number; actor: string },
): Promise<string> {
  if (!isSpeechRequest(input.request)) {
    throw new ValidationError("Ungültiger Sprechwunsch.");
  }
  const request = input.request;
  return db.transaction(async (tx) => {
    const vehicle = await lockDeployedVehicle(tx, input.id);
    if (vehicle.speechRequest === 0 && request === 5) {
      throw new ValidationError(
        `Für „${vehicle.callSign}“ ist bereits ein priorisierter Sprechwunsch offen.`,
      );
    }
    if (vehicle.speechRequest === request) return vehicle.frameOperationId;
    await tx.query(
      `UPDATE frame_operation_vehicles
          SET speech_request = $2, speech_requested_at = clock_timestamp()
        WHERE id = $1`,
      [vehicle.id, request],
    );
    const text = `${speechRequestText(request)} (${request})`;
    await record(
      tx,
      vehicle,
      input.actor,
      {
        journal: ["sprechwunsch", `${vehicle.callSign}: ${text}`],
        log: ["sprechwunsch", `Fahrzeug „${vehicle.callSign}“: ${text}`],
      },
      statusJournalTarget(vehicle),
    );
    return vehicle.frameOperationId;
  });
}

/** Quittiert den offenen Sprechwunsch eines Fahrzeugs. */
export async function acknowledgeSpeechRequest(
  db: Db,
  input: { id: string; actor: string },
): Promise<string> {
  return db.transaction(async (tx) => {
    const vehicle = await lockDeployedVehicle(tx, input.id);
    const request = vehicle.speechRequest;
    if (!isSpeechRequest(request)) {
      throw new ValidationError("Es gibt keinen offenen Sprechwunsch.");
    }
    await tx.query(
      `UPDATE frame_operation_vehicles
          SET speech_request = NULL, speech_requested_at = NULL
        WHERE id = $1`,
      [vehicle.id],
    );
    await record(
      tx,
      vehicle,
      input.actor,
      {
        journal: [
          "sprechwunsch-quittiert",
          `${vehicle.callSign}: ${speechRequestText(request)} quittiert`,
        ],
        log: [
          "sprechwunsch-quittiert",
          `Fahrzeug „${vehicle.callSign}“: ${speechRequestText(request)} (${request}) quittiert`,
        ],
      },
      statusJournalTarget(vehicle),
    );
    return vehicle.frameOperationId;
  });
}

/**
 * Ändert die Besatzung (F/UF/E, je 0 bis 99). Steht mit der bisherigen im
 * ETB des Rahmeneinsatzes und im technischen Einsatzprotokoll; bleibt sie gleich,
 * geschieht nichts.
 */
export async function setVehicleCrew(
  db: Db,
  input: { id: string; crew: Crew; actor: string },
): Promise<string> {
  const crew = requireCrew(input.crew);
  return db.transaction(async (tx) => {
    const vehicle = await lockDeployedVehicle(tx, input.id);
    if (!(await changeCrewLocked(tx, vehicle, crew, input.actor))) {
      return vehicle.frameOperationId;
    }
    // Wer eingeteilt ist, bestimmt sonst die Besatzung; von Hand geändert
    // bleibt sie so, bis jemand sie wieder aus der Einteilung übernimmt.
    await tx.query(
      `UPDATE frame_operation_vehicles
          SET crew_by_hand = EXISTS (
            SELECT 1 FROM assignments
             WHERE frame_operation_vehicle_id = $1 AND ended_at IS NULL)
        WHERE id = $1`,
      [vehicle.id],
    );
    return vehicle.frameOperationId;
  });
}

/**
 * Setzt die Besatzung eines gesperrten Fahrzeugs; steht mit der bisherigen
 * im ETB des Rahmeneinsatzes und im technischen Einsatzprotokoll. Liefert,
 * ob sie sich geändert hat.
 */
export async function changeCrewLocked(
  tx: Queryable,
  vehicle: FrameOperationVehicle,
  crew: Crew,
  actor: string,
): Promise<boolean> {
  const before = formatStrength(vehicle.crew);
  const after = formatStrength(crew);
  if (before === after) return false;
  await tx.query(
    `UPDATE frame_operation_vehicles SET leaders = $2, sub_leaders = $3, crew = $4
      WHERE id = $1`,
    [vehicle.id, crew.leaders, crew.subLeaders, crew.crew],
  );
  await record(
    tx,
    vehicle,
    actor,
    {
      journal: [
        "besatzung-geändert",
        `Besatzung ${vehicle.callSign}: ${after} (vorher ${before})`,
      ],
      log: [
        "besatzung-geändert",
        `Fahrzeug „${vehicle.callSign}“: Besatzung ${before} → ${after}`,
      ],
    },
    rahmenEtb(vehicle),
  );
  return true;
}

/**
 * Verknüpft das Fahrzeug mit einem Kartenzeichen seines Rahmeneinsatzes, oder löst
 * mit `null` die bestehende Verknüpfung. Ein Kartenzeichen gehört höchstens
 * einem eingesetzten Fahrzeug. Steht nur im technischen Einsatzprotokoll.
 */
export async function linkVehicleSymbol(
  db: Db,
  input: { id: string; mapSymbolId: string | null; actor: string },
): Promise<string> {
  if (input.mapSymbolId !== null) assertUuid(input.mapSymbolId);
  return db.transaction(async (tx) => {
    const vehicle = await lockDeployedVehicle(tx, input.id);
    if (
      input.mapSymbolId !== null &&
      input.mapSymbolId === vehicle.mapSymbolId
    ) {
      return vehicle.frameOperationId;
    }
    if (input.mapSymbolId === null) {
      const before = await symbolOf(
        tx,
        vehicle.frameOperationId,
        vehicle.mapSymbolId,
      );
      await tx.query(
        "UPDATE frame_operation_vehicles SET map_symbol_id = NULL WHERE id = $1",
        [vehicle.id],
      );
      await appendLogEntry(tx, {
        frameOperationId: vehicle.frameOperationId,
        kind: "fahrzeug-verknüpfung-gelöst",
        actor: input.actor,
        text: `Verknüpfung von Fahrzeug „${vehicle.callSign}“ mit Kartenzeichen „${symbolName(before)}“ gelöst`,
      });
      return vehicle.frameOperationId;
    }
    const symbol = await symbolOf(
      tx,
      vehicle.frameOperationId,
      input.mapSymbolId,
    );
    // Atomar, weil lockDeployedVehicle den Rahmeneinsatz sperrt und das Kartenzeichen
    // zum selben Rahmeneinsatz gehört: Gleichzeitige Verknüpfungen laufen
    // nacheinander, die zweite findet die erste hier vor. Der eindeutige
    // Index ist nur der Rückhalt der Datenbank.
    const { rows: taken } = await tx.query<{ call_sign: string }>(
      `SELECT call_sign FROM frame_operation_vehicles
        WHERE map_symbol_id = $1 AND released_at IS NULL AND id <> $2`,
      [input.mapSymbolId, vehicle.id],
    );
    if (taken[0]) {
      throw new ValidationError(
        `Dieses Kartenzeichen ist bereits mit „${taken[0].call_sign}“ verknüpft.`,
      );
    }
    await tx.query(
      "UPDATE frame_operation_vehicles SET map_symbol_id = $2 WHERE id = $1",
      [vehicle.id, input.mapSymbolId],
    );
    await appendLogEntry(tx, {
      frameOperationId: vehicle.frameOperationId,
      kind: "fahrzeug-verknüpft",
      actor: input.actor,
      text: `Fahrzeug „${vehicle.callSign}“ mit Kartenzeichen „${symbolName(symbol)}“ verknüpft`,
    });
    return vehicle.frameOperationId;
  });
}

/**
 * Legt für das Fahrzeug ein Kartenzeichen an (sein Zeichen aus den Stammdaten,
 * ohne eines keines, mit dem Funkrufnamen als Bezeichnung), manuell verortet
 * an `lat`/`lng`,
 * und verknüpft es; eine bisherige Verknüpfung wird ersetzt.
 */
export async function createVehicleSymbol(
  db: Db,
  input: { id: string; lat: number; lng: number; actor: string },
): Promise<string> {
  return db.transaction(async (tx) => {
    const vehicle = await lockDeployedVehicle(tx, input.id);
    const symbol = await createMapSymbol(tx, {
      frameOperationId: vehicle.frameOperationId,
      composition: vehicleSymbolComposition(vehicle),
      lat: input.lat,
      lng: input.lng,
    });
    await tx.query(
      "UPDATE frame_operation_vehicles SET map_symbol_id = $2 WHERE id = $1",
      [vehicle.id, symbol.id],
    );
    await appendLogEntry(tx, {
      frameOperationId: vehicle.frameOperationId,
      kind: "fahrzeug-verknüpft",
      actor: input.actor,
      text: `Kartenzeichen „${symbolName(symbol.composition)}“ für Fahrzeug „${vehicle.callSign}“ angelegt und verknüpft`,
    });
    return vehicle.frameOperationId;
  });
}

/** Die Komposition eines Kartenzeichens im Rahmeneinsatz, sonst wirft sie. */
async function symbolOf(
  tx: Queryable,
  frameOperationId: string,
  mapSymbolId: string | null,
): Promise<SymbolComposition> {
  const { rows } = await tx.query<{ composition: SymbolComposition }>(
    "SELECT composition FROM map_symbols WHERE id = $1 AND frame_operation_id = $2",
    [mapSymbolId, frameOperationId],
  );
  if (!rows[0]) {
    throw new ValidationError(
      mapSymbolId === null
        ? "Das Fahrzeug ist mit keinem Kartenzeichen verknüpft."
        : "Kartenzeichen nicht gefunden.",
    );
  }
  return rows[0].composition;
}

/**
 * Sperrt ein eingesetztes Fahrzeug samt seinem Rahmeneinsatz für eine Änderung:
 * erst den Rahmeneinsatz (wie jeder ETB-Eintrag), dann das Fahrzeug, damit
 * gleichzeitige Änderungen nacheinander laufen. Nur in einer Transaktion.
 */
export async function lockDeployedVehicle(
  tx: Queryable,
  id: string,
): Promise<FrameOperationVehicle> {
  const frameOperationId = await frameOperationOfVehicle(id)(tx);
  if (!frameOperationId) throw notDeployed();
  await lockOpenFrameOperation(tx, frameOperationId);
  const { rows } = await tx.query<Row>(
    `SELECT ${COLUMNS} FROM frame_operation_vehicles
      WHERE id = $1 AND released_at IS NULL FOR UPDATE`,
    [id],
  );
  if (!rows[0]) throw notDeployed();
  return toFrameOperationVehicle(rows[0]);
}

const notDeployed = () =>
  new ValidationError("Das Fahrzeug ist nicht eingesetzt.");

/**
 * Ein Ereignis am Fahrzeug: fachlich ins ETB `journal` (ohne: keines),
 * technisch ins Protokoll seines Rahmeneinsatzes. Einsetzen und Herauslösen gehen
 * ins ETB des Rahmeneinsatzes selbst, Status und Sprechwunsch dorthin, wohin
 * {@link statusJournalTarget} sie schickt. In der Vorbereitung gibt es noch
 * kein ETB; dann steht es nur im technischen Protokoll.
 */
async function record(
  tx: Queryable,
  vehicle: FrameOperationVehicle,
  actor: string,
  entries: {
    journal: [JournalEntryType, string];
    log: [FrameOperationLogKind, string];
  },
  journal: JournalTarget | null,
): Promise<void> {
  // Der Rahmeneinsatz ist hier schon gesperrt; das liest nur seinen Status.
  const planned =
    (await lockFrameOperation(tx, vehicle.frameOperationId)) === "planned";
  if (journal && !planned) {
    await appendJournal(tx, journal, actor, entries.journal);
  }
  await appendLogEntry(tx, {
    frameOperationId: vehicle.frameOperationId,
    kind: entries.log[0],
    actor,
    text: entries.log[1],
  });
}

async function appendJournal(
  tx: Queryable,
  target: JournalTarget,
  actor: string,
  [type, text]: [JournalEntryType, string],
): Promise<void> {
  await appendEntry(tx, {
    frameOperationId: target.frameOperationId,
    incidentId: target.incidentId,
    type,
    text,
    author: actor,
    route: NO_ROUTE,
  });
}
