import { randomUUID } from "node:crypto";
import {
  type AssignmentFunction,
  countStrengths,
  DEFAULT_STRENGTH,
  FUNCTIONS_OF,
  functionLabel,
  isAssignmentFunction,
  isStrength,
  isTrupp,
  type PlaceKind,
  type Strength,
} from "@/helfer/assignment-functions";
import type { Crew } from "@/masterdata/master-data";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { lockOpenFrameOperation } from "@/server/frame-operations/frame-operations";
import { queuePush } from "@/server/push/push";
import { assertObject, assertUuid, ValidationError } from "@/server/validation";
import {
  changeCrewLocked,
  lockDeployedVehicle,
} from "@/server/vehicles/frame-operation-vehicles";
import { helferDisplayName } from "./helfer-names";

/*
 * Einteilung (Spezifikation 24): Wer im Rahmeneinsatz anwesend ist, teilt
 * die Führung einer Stelle zu: Führung, einem Fahrzeug oder Trupp, einer UHS
 * oder einem Bereitstellungsraum, je mit Funktion und Stärke. Je Person gibt
 * es höchstens eine offene Einteilung; ein Wechsel beendet die alte und
 * beginnt eine neue. Die Besatzung eines Fahrzeugs folgt seiner Einteilung,
 * bis jemand sie von Hand ändert.
 */

/** Rollen, deren Konten sich einteilen lassen. */
const ASSIGNABLE_ROLES = ["helfer", "fuehrung", "admin"];

export const NOT_ASSIGNABLE =
  "Diese Person lässt sich nicht einteilen (deaktiviert oder ohne passende Rolle).";

/** Eine Person, wie die Einteilung sie zeigt. */
export interface Person {
  userId: string;
  displayName: string;
  username: string;
  /** Ob sie sich anmelden kann; vorab angelegte Helfer haben noch keinen Zugang. */
  hasAccess: boolean;
}

export interface AssignedPerson extends Person {
  assignmentId: string;
  function: AssignmentFunction;
  strength: Strength;
  since: Date;
}

export interface AssignmentBoard {
  /** Anwesend, aber nirgends eingeteilt. */
  present: (Person & { since: Date })[];
  fuehrung: AssignedPerson[];
  vehicles: {
    id: string;
    callSign: string;
    vehicleType: string;
    trupp: boolean;
    crew: Crew;
    crewByHand: boolean;
    people: AssignedPerson[];
  }[];
  stations: {
    id: string;
    name: string;
    kind: "uhs" | "bereitstellungsraum";
    people: AssignedPerson[];
  }[];
}

interface PersonRow {
  user_id: string;
  username: string;
  first_name: string | null;
  last_name: string | null;
  abbreviation: string | null;
  has_access: boolean;
}

const PERSON_COLUMNS = `u.id AS user_id, u.username, u.first_name, u.last_name,
  o.abbreviation, u.access_since IS NOT NULL AS has_access`;
const PERSON_JOIN = `JOIN users u ON u.id = x.user_id
  LEFT JOIN organizational_units o ON o.id = u.organizational_unit_id`;
const PERSON_ORDER = "lower(u.last_name), lower(u.first_name), u.username";

const nameOf = (r: PersonRow) =>
  r.first_name && r.last_name
    ? helferDisplayName({
        firstName: r.first_name,
        lastName: r.last_name,
        abbreviation: r.abbreviation,
      })
    : r.username;

const toPerson = (r: PersonRow): Person => ({
  userId: r.user_id,
  displayName: nameOf(r),
  username: r.username,
  hasAccess: r.has_access,
});

interface AssignmentRow extends PersonRow {
  id: string;
  place: "fuehrung" | "fahrzeug" | "stelle";
  frame_operation_vehicle_id: string | null;
  station_id: string | null;
  function: AssignmentFunction;
  strength: Strength;
  started_at: Date;
}

/** Die Tafel „Einteilung“ eines Rahmeneinsatzes. */
export async function assignmentBoard(
  db: Queryable,
  frameOperationId: string,
): Promise<AssignmentBoard> {
  const open = await db.query<AssignmentRow>(
    `SELECT x.id, x.place, x.frame_operation_vehicle_id, x.station_id,
            x.function, x.strength, x.started_at, ${PERSON_COLUMNS}
       FROM assignments x ${PERSON_JOIN}
      WHERE x.frame_operation_id = $1 AND x.ended_at IS NULL
      ORDER BY CASE x.strength WHEN 'F' THEN 0 WHEN 'UF' THEN 1 ELSE 2 END,
               ${PERSON_ORDER}`,
    [frameOperationId],
  );
  const present = await db.query<PersonRow & { since: Date }>(
    `SELECT ${PERSON_COLUMNS}, x.since
       FROM attendances x ${PERSON_JOIN}
      WHERE x.frame_operation_id = $1
        AND NOT EXISTS (SELECT 1 FROM assignments a
                         WHERE a.frame_operation_id = x.frame_operation_id
                           AND a.user_id = x.user_id AND a.ended_at IS NULL)
      ORDER BY ${PERSON_ORDER}`,
    [frameOperationId],
  );
  const vehicles = await db.query<{
    id: string;
    call_sign: string;
    vehicle_type: string;
    leaders: number;
    sub_leaders: number;
    crew: number;
    crew_by_hand: boolean;
  }>(
    `SELECT id, call_sign, vehicle_type, leaders, sub_leaders, crew, crew_by_hand
       FROM frame_operation_vehicles
      WHERE frame_operation_id = $1 AND released_at IS NULL
      ORDER BY lower(call_sign)`,
    [frameOperationId],
  );
  const stations = await db.query<{
    id: string;
    name: string;
    kind: "uhs" | "bereitstellungsraum";
  }>(
    `SELECT id, name, kind FROM stations
      WHERE frame_operation_id = $1 AND kind IN ('uhs', 'bereitstellungsraum')
      ORDER BY kind DESC, lower(name)`,
    [frameOperationId],
  );
  const assigned = open.rows.map((r) => ({
    row: r,
    person: {
      ...toPerson(r),
      assignmentId: r.id,
      function: r.function,
      strength: r.strength,
      since: new Date(r.started_at),
    } satisfies AssignedPerson,
  }));
  const where = (test: (r: AssignmentRow) => boolean) =>
    assigned.filter((a) => test(a.row)).map((a) => a.person);
  return {
    present: present.rows.map((r) => ({
      ...toPerson(r),
      since: new Date(r.since),
    })),
    fuehrung: where((r) => r.place === "fuehrung"),
    vehicles: vehicles.rows.map((v) => ({
      id: v.id,
      callSign: v.call_sign,
      vehicleType: v.vehicle_type,
      trupp: isTrupp(v.vehicle_type),
      crew: { leaders: v.leaders, subLeaders: v.sub_leaders, crew: v.crew },
      crewByHand: v.crew_by_hand,
      people: where((r) => r.frame_operation_vehicle_id === v.id),
    })),
    stations: stations.rows.map((s) => ({
      ...s,
      people: where((r) => r.station_id === s.id),
    })),
  };
}

/** Wohin jemand eingeteilt wird. */
export type AssignmentTarget =
  | { place: "fuehrung" }
  | { place: "fahrzeug"; vehicleId: string }
  | { place: "stelle"; stationId: string };

export interface AssignmentInput {
  userId: string;
  target: AssignmentTarget;
  function: AssignmentFunction;
  strength: Strength;
}

const INVALID = "Ungültige Einteilung.";

export function requireAssignmentInput(raw: unknown): AssignmentInput {
  assertObject(raw, INVALID);
  assertUuid(raw.userId);
  assertObject(raw.target, INVALID);
  const t = raw.target;
  let target: AssignmentTarget;
  if (t.place === "fuehrung") target = { place: "fuehrung" };
  else if (t.place === "fahrzeug") {
    assertUuid(t.vehicleId);
    target = { place: "fahrzeug", vehicleId: t.vehicleId };
  } else if (t.place === "stelle") {
    assertUuid(t.stationId);
    target = { place: "stelle", stationId: t.stationId };
  } else throw new ValidationError(INVALID);
  if (!isAssignmentFunction(raw.function)) {
    throw new ValidationError("Unbekannte Funktion.");
  }
  const strength = raw.strength ?? DEFAULT_STRENGTH[raw.function];
  if (!isStrength(strength)) {
    throw new ValidationError("Die Stärke ist F, UF oder E.");
  }
  return { userId: raw.userId, target, function: raw.function, strength };
}

/** Die Stelle eines Ziels im Rahmeneinsatz, gesperrt; sonst ein Fehler. */
async function resolveTarget(
  tx: Queryable,
  frameOperationId: string,
  target: AssignmentTarget,
): Promise<{ kind: PlaceKind; label: string; trupp: boolean }> {
  if (target.place === "fuehrung") {
    return { kind: "fuehrung", label: "Führung", trupp: false };
  }
  if (target.place === "fahrzeug") {
    const { rows } = await tx.query<{
      call_sign: string;
      vehicle_type: string;
    }>(
      `SELECT call_sign, vehicle_type FROM frame_operation_vehicles
        WHERE id = $1 AND frame_operation_id = $2 AND released_at IS NULL`,
      [target.vehicleId, frameOperationId],
    );
    if (!rows[0]) {
      throw new ValidationError("Das Fahrzeug ist nicht eingesetzt.");
    }
    return {
      kind: "fahrzeug",
      label: rows[0].call_sign,
      trupp: isTrupp(rows[0].vehicle_type),
    };
  }
  const { rows } = await tx.query<{ name: string; kind: string }>(
    "SELECT name, kind FROM stations WHERE id = $1 AND frame_operation_id = $2",
    [target.stationId, frameOperationId],
  );
  const kind = rows[0]?.kind;
  if (kind !== "uhs" && kind !== "bereitstellungsraum") {
    throw new ValidationError(
      "Einteilen lässt sich nur in eine UHS oder einen Bereitstellungsraum.",
    );
  }
  return { kind, label: rows[0].name, trupp: false };
}

async function lockAssignable(tx: Queryable, userId: string): Promise<string> {
  const { rows } = await tx.query<PersonRow>(
    `SELECT ${PERSON_COLUMNS} FROM (SELECT $1::uuid AS user_id) x ${PERSON_JOIN}
      WHERE u.deactivated_at IS NULL AND u.role = ANY($2)
      FOR UPDATE OF u`,
    [userId, ASSIGNABLE_ROLES],
  );
  if (!rows[0]) throw new ValidationError(NOT_ASSIGNABLE);
  return nameOf(rows[0]);
}

async function nameOfUser(tx: Queryable, userId: string): Promise<string> {
  const { rows } = await tx.query<PersonRow>(
    `SELECT ${PERSON_COLUMNS} FROM (SELECT $1::uuid AS user_id) x ${PERSON_JOIN}`,
    [userId],
  );
  if (!rows[0]) throw new ValidationError("Diese Person gibt es nicht.");
  return nameOf(rows[0]);
}

interface OpenAssignment {
  id: string;
  place: "fuehrung" | "fahrzeug" | "stelle";
  frame_operation_vehicle_id: string | null;
  station_id: string | null;
  function: AssignmentFunction;
  strength: Strength;
}

async function openAssignmentOf(
  tx: Queryable,
  frameOperationId: string,
  userId: string,
): Promise<OpenAssignment | null> {
  const { rows } = await tx.query<OpenAssignment>(
    `SELECT id, place, frame_operation_vehicle_id, station_id, function, strength
       FROM assignments
      WHERE frame_operation_id = $1 AND user_id = $2 AND ended_at IS NULL
      FOR UPDATE`,
    [frameOperationId, userId],
  );
  return rows[0] ?? null;
}

const targetOf = (a: OpenAssignment): AssignmentTarget =>
  a.place === "fahrzeug"
    ? { place: "fahrzeug", vehicleId: a.frame_operation_vehicle_id as string }
    : a.place === "stelle"
      ? { place: "stelle", stationId: a.station_id as string }
      : { place: "fuehrung" };

const sameTarget = (a: AssignmentTarget, b: AssignmentTarget) =>
  JSON.stringify(a) === JSON.stringify(b);

const placeText = (
  place: { label: string; trupp: boolean },
  fn: AssignmentFunction,
  strength: Strength,
) =>
  `${place.label}, ${functionLabel(fn, { trupp: place.trupp })} (${strength})`;

/**
 * Teilt eine Person ein oder wechselt ihre Einteilung; sie ist damit auch
 * anwesend. Steht im technischen Einsatzprotokoll; die Besatzung der
 * betroffenen Fahrzeuge folgt, außer sie ist von Hand gesetzt.
 */
export async function assign(
  db: Db,
  frameOperationId: string,
  raw: unknown,
  actor: string,
): Promise<void> {
  assertUuid(frameOperationId);
  const input = requireAssignmentInput(raw);
  await db.transaction(async (tx) => {
    const status = await lockOpenFrameOperation(tx, frameOperationId);
    const name = await lockAssignable(tx, input.userId);
    const place = await resolveTarget(tx, frameOperationId, input.target);
    if (!FUNCTIONS_OF[place.kind].includes(input.function)) {
      throw new ValidationError(
        `${functionLabel(input.function)} passt nicht zu ${place.label}.`,
      );
    }
    // Eine Person ist höchstens in einem laufenden Rahmeneinsatz eingeteilt
    // (Andreas, 08./09.12.2026); vorbereiten lässt sie sich trotzdem, beim
    // „Dienst eröffnen“ fällt die Entscheidung. Die Datenbank hält das auch
    // (Migrationen 095, 096).
    const elsewhere =
      status === "active" &&
      (await assignedElsewhere(tx, frameOperationId, input.userId));
    if (elsewhere) {
      throw new ValidationError(
        `${name} ist bereits in „${elsewhere}“ eingeteilt. Erst dort die Einteilung beenden.`,
      );
    }
    const previous = await openAssignmentOf(tx, frameOperationId, input.userId);
    if (
      previous &&
      sameTarget(targetOf(previous), input.target) &&
      previous.function === input.function &&
      previous.strength === input.strength
    ) {
      return;
    }
    let before = "";
    if (previous) {
      await endRow(tx, previous.id, actor);
      const old = await resolveTarget(tx, frameOperationId, targetOf(previous));
      before = ` (vorher ${placeText(old, previous.function, previous.strength)})`;
    }
    await tx.query(
      `INSERT INTO assignments (id, frame_operation_id, user_id, place,
         frame_operation_vehicle_id, station_id, function, strength, started_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        randomUUID(),
        frameOperationId,
        input.userId,
        input.target.place,
        input.target.place === "fahrzeug" ? input.target.vehicleId : null,
        input.target.place === "stelle" ? input.target.stationId : null,
        input.function,
        input.strength,
        actor,
      ],
    );
    await tx.query(
      `INSERT INTO attendances (frame_operation_id, user_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [frameOperationId, input.userId],
    );
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "helfer-eingeteilt",
      actor,
      text: `${name} eingeteilt: ${placeText(place, input.function, input.strength)}${before}`,
    });
    await queuePush(tx, [input.userId], {
      title: "Neue Einteilung",
      body: placeText(place, input.function, input.strength),
      url: "/h",
      tag: `einteilung-${frameOperationId}`,
    });
    const vehicles = new Set<string>();
    if (previous?.frame_operation_vehicle_id) {
      vehicles.add(previous.frame_operation_vehicle_id);
    }
    if (input.target.place === "fahrzeug") vehicles.add(input.target.vehicleId);
    for (const id of vehicles) await followAssignments(tx, id, actor);
  });
}

/** Der andere laufende Rahmeneinsatz, in dem die Person eingeteilt ist. */
async function assignedElsewhere(
  tx: Queryable,
  frameOperationId: string,
  userId: string,
): Promise<string | null> {
  const { rows } = await tx.query<{ name: string }>(
    `SELECT f.name FROM assignments a
       JOIN frame_operations f ON f.id = a.frame_operation_id
      WHERE a.user_id = $2 AND a.ended_at IS NULL
        AND a.frame_operation_id <> $1 AND f.status = 'active'
      LIMIT 1`,
    [frameOperationId, userId],
  );
  return rows[0]?.name ?? null;
}

async function endRow(tx: Queryable, id: string, actor: string) {
  await tx.query(
    `UPDATE assignments SET ended_at = clock_timestamp(), ended_by = $2
      WHERE id = $1`,
    [id, actor],
  );
}

/**
 * Beendet die Einteilung einer Person; mit `leave` ist sie auch nicht mehr
 * anwesend. Steht im technischen Einsatzprotokoll.
 */
export async function endAssignment(
  db: Db,
  frameOperationId: string,
  userId: unknown,
  actor: string,
  options: { leave?: boolean } = {},
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(userId);
  await db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, frameOperationId);
    const name = await nameOfUser(tx, userId);
    const previous = await endOpenAssignment(
      tx,
      frameOperationId,
      userId,
      actor,
    );
    if (options.leave) {
      const { rows } = await tx.query(
        `DELETE FROM attendances WHERE frame_operation_id = $1 AND user_id = $2
         RETURNING user_id`,
        [frameOperationId, userId],
      );
      if (rows.length > 0) {
        await appendLogEntry(tx, {
          frameOperationId,
          kind: "anwesenheit-beendet",
          actor,
          text: `${name} nicht mehr anwesend`,
        });
      }
    } else if (!previous) {
      throw new ValidationError("Diese Person ist nicht eingeteilt.");
    }
  });
}

/**
 * Beendet die offene Einteilung einer Person in einem gesperrten
 * Rahmeneinsatz, wie {@link endAssignment}, in der Transaktion des Aufrufers.
 * Liefert, ob es eine gab.
 */
export async function endOpenAssignment(
  tx: Queryable,
  frameOperationId: string,
  userId: string,
  actor: string,
): Promise<boolean> {
  const name = await nameOfUser(tx, userId);
  const previous = await openAssignmentOf(tx, frameOperationId, userId);
  if (previous) {
    await endRow(tx, previous.id, actor);
    const old = await resolveTarget(tx, frameOperationId, targetOf(previous));
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "einteilung-beendet",
      actor,
      text: `${name}: Einteilung ${placeText(old, previous.function, previous.strength)} beendet`,
    });
    await queuePush(tx, [userId], {
      title: "Einteilung beendet",
      body: placeText(old, previous.function, previous.strength),
      url: "/h",
      tag: `einteilung-${frameOperationId}`,
    });
    if (previous.frame_operation_vehicle_id) {
      await followAssignments(tx, previous.frame_operation_vehicle_id, actor);
    }
  }
  return !!previous;
}

/**
 * Beim „Dienst eröffnen“ (Andreas, 09.12.2026): Die Besatzung, die im
 * laufenden Rahmeneinsatz auf einem übernommenen Fahrzeug eingeteilt ist,
 * geht mit ihm, mit Funktion und Stärke. Wer im neuen schon eingeteilt ist
 * oder in `except` steht, bleibt außen vor. Vor dem Herauslösen aus dem
 * laufenden aufrufen, das die alte Einteilung beendet.
 */
export async function carryCrew(
  tx: Queryable,
  input: {
    fromVehicleId: string;
    toFrameOperationId: string;
    toVehicleId: string;
    actor: string;
    except: string[];
  },
): Promise<void> {
  const { rows } = await tx.query<{
    user_id: string;
    function: AssignmentFunction;
    strength: Strength;
  }>(
    `SELECT a.user_id, a.function, a.strength FROM assignments a
      WHERE a.frame_operation_vehicle_id = $1 AND a.ended_at IS NULL
        AND a.user_id <> ALL($3::uuid[])
        AND NOT EXISTS (SELECT 1 FROM assignments n
                         WHERE n.user_id = a.user_id AND n.ended_at IS NULL
                           AND n.frame_operation_id = $2)
      ORDER BY a.started_at`,
    [input.fromVehicleId, input.toFrameOperationId, input.except],
  );
  if (rows.length === 0) return;
  const target = { place: "fahrzeug", vehicleId: input.toVehicleId } as const;
  const place = await resolveTarget(tx, input.toFrameOperationId, target);
  for (const row of rows) {
    await tx.query(
      `INSERT INTO assignments (id, frame_operation_id, user_id, place,
         frame_operation_vehicle_id, function, strength, started_by)
       VALUES ($1, $2, $3, 'fahrzeug', $4, $5, $6, $7)`,
      [
        randomUUID(),
        input.toFrameOperationId,
        row.user_id,
        input.toVehicleId,
        row.function,
        row.strength,
        input.actor,
      ],
    );
    await tx.query(
      `INSERT INTO attendances (frame_operation_id, user_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [input.toFrameOperationId, row.user_id],
    );
    await appendLogEntry(tx, {
      frameOperationId: input.toFrameOperationId,
      kind: "helfer-eingeteilt",
      actor: input.actor,
      text: `${await nameOfUser(tx, row.user_id)} eingeteilt: ${placeText(place, row.function, row.strength)} (mit dem Fahrzeug übernommen)`,
    });
  }
  await followAssignments(tx, input.toVehicleId, input.actor);
}

/**
 * Trägt eine Person als anwesend ein, die ohne Registrierungs-QR gekommen
 * ist, etwa einen vorab angelegten Helfer ohne Zugang.
 */
export async function addPresent(
  db: Db,
  frameOperationId: string,
  userId: unknown,
  actor: string,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(userId);
  await db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, frameOperationId);
    const name = await lockAssignable(tx, userId);
    const { rows } = await tx.query(
      `INSERT INTO attendances (frame_operation_id, user_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING RETURNING user_id`,
      [frameOperationId, userId],
    );
    if (rows.length === 0) return;
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "helfer-anwesend",
      actor,
      text: `${name} ist anwesend (eingetragen)`,
    });
  });
}

/** Wer sich einteilen lässt und noch nicht anwesend ist, nach Namen. */
export async function assignableAbsent(
  db: Queryable,
  frameOperationId: string,
): Promise<Person[]> {
  const { rows } = await db.query<PersonRow>(
    `SELECT ${PERSON_COLUMNS}
       FROM users u LEFT JOIN organizational_units o ON o.id = u.organizational_unit_id
      WHERE u.deactivated_at IS NULL AND u.role = ANY($2)
        AND NOT EXISTS (SELECT 1 FROM attendances a
                         WHERE a.frame_operation_id = $1 AND a.user_id = u.id)
      ORDER BY ${PERSON_ORDER}`,
    [frameOperationId, ASSIGNABLE_ROLES],
  );
  return rows.map(toPerson);
}

/**
 * „Aus Einteilung übernehmen“: Die Besatzung des Fahrzeugs folgt wieder
 * seiner Einteilung.
 */
export async function crewFromAssignments(
  db: Db,
  vehicleId: unknown,
  actor: string,
): Promise<string> {
  assertUuid(vehicleId);
  return db.transaction(async (tx) => {
    const vehicle = await lockDeployedVehicle(tx, vehicleId);
    await tx.query(
      "UPDATE frame_operation_vehicles SET crew_by_hand = false WHERE id = $1",
      [vehicle.id],
    );
    await appendLogEntry(tx, {
      frameOperationId: vehicle.frameOperationId,
      kind: "besatzung-aus-einteilung",
      actor,
      text: `Fahrzeug „${vehicle.callSign}“: Besatzung folgt wieder der Einteilung`,
    });
    await followAssignments(tx, vehicle.id, actor);
    return vehicle.frameOperationId;
  });
}

/** Setzt die Besatzung aus der Einteilung, außer sie ist von Hand gesetzt. */
async function followAssignments(
  tx: Queryable,
  vehicleId: string,
  actor: string,
): Promise<void> {
  const vehicle = await lockDeployedVehicle(tx, vehicleId);
  const { rows } = await tx.query<{ crew_by_hand: boolean }>(
    "SELECT crew_by_hand FROM frame_operation_vehicles WHERE id = $1",
    [vehicleId],
  );
  if (rows[0].crew_by_hand) return;
  const strengths = await tx.query<{ strength: Strength }>(
    `SELECT strength FROM assignments
      WHERE frame_operation_vehicle_id = $1 AND ended_at IS NULL`,
    [vehicleId],
  );
  await changeCrewLocked(
    tx,
    vehicle,
    countStrengths(strengths.rows.map((r) => r.strength)),
    actor,
  );
}

/** Eine Zeile der Einteilungsliste im Archiv. */
export interface AssignmentRecord {
  displayName: string;
  place: string;
  function: string;
  strength: Strength;
  startedAt: Date;
  startedBy: string;
  endedAt: Date | null;
  endedBy: string | null;
}

/** Alle Einteilungen eines Rahmeneinsatzes, auch beendete, nach Beginn. */
export async function assignmentHistory(
  db: Queryable,
  frameOperationId: string,
): Promise<AssignmentRecord[]> {
  const { rows } = await db.query<
    PersonRow & {
      function: AssignmentFunction;
      strength: Strength;
      started_at: Date;
      started_by: string;
      ended_at: Date | null;
      ended_by: string | null;
      call_sign: string | null;
      vehicle_type: string | null;
      station_name: string | null;
    }
  >(
    `SELECT ${PERSON_COLUMNS}, x.function, x.strength, x.started_at,
            x.started_by, x.ended_at, x.ended_by, v.call_sign, v.vehicle_type,
            s.name AS station_name
       FROM assignments x ${PERSON_JOIN}
       LEFT JOIN frame_operation_vehicles v ON v.id = x.frame_operation_vehicle_id
       LEFT JOIN stations s ON s.id = x.station_id
      WHERE x.frame_operation_id = $1
      ORDER BY x.started_at, ${PERSON_ORDER}`,
    [frameOperationId],
  );
  return rows.map((r) => ({
    displayName: nameOf(r),
    place: r.call_sign ?? r.station_name ?? "Führung",
    function: functionLabel(r.function, {
      trupp: r.vehicle_type ? isTrupp(r.vehicle_type) : false,
    }),
    strength: r.strength,
    startedAt: new Date(r.started_at),
    startedBy: r.started_by,
    endedAt: r.ended_at ? new Date(r.ended_at) : null,
    endedBy: r.ended_by,
  }));
}
