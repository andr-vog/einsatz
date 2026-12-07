import {
  mayWorkInFrameOperation,
  visibleFrameOperationIds,
} from "@/server/auth/permissions";
import { findUserBySessionToken } from "@/server/auth/sessions";
import type { AuthenticatedUser } from "@/server/auth/users";
import type { Db, Queryable } from "@/server/db/db";
import { isUuid } from "@/server/db/uuid";
import { listIncidents } from "@/server/incidents/incidents";
import { listSections } from "@/server/sections/sections";
import { listStrengthReports } from "@/server/strength/strength-reports";
import { byStation } from "@/server/strength/total-strength";
import { listFrameOperationVehicles } from "@/server/vehicles/frame-operation-vehicles";
import { type Total, totalOf } from "@/strength/total";
import { type VehicleTotals, vehicleTotals } from "@/vehicles/totals";

/** So lange nach seinem Abschluss ist ein Rahmeneinsatz mobil noch abrufbar. */
export const MOBILE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Ein Rahmeneinsatz, wie die Mobilansicht ihn listet. */
export interface MobileFrameOperation {
  id: string;
  name: string;
  startedAt: Date;
  /** Null, solange er läuft. */
  closedAt: Date | null;
  openIncidents: number;
  /** Übung/Test. */
  exercise: boolean;
}

interface Row {
  id: string;
  name: string;
  started_at: string | Date;
  closed_at: string | Date | null;
  open_incidents: number;
  exercise: boolean;
}

const toMobileFrameOperation = (row: Row): MobileFrameOperation => ({
  id: row.id,
  name: row.name,
  startedAt: new Date(row.started_at),
  closedAt: row.closed_at ? new Date(row.closed_at) : null,
  openIncidents: row.open_incidents,
  exercise: row.exercise,
});

/**
 * Laufend, oder vor weniger als 24 Stunden abgeschlossen; eine Vorbereitung
 * ist noch kein laufender Einsatz. Die Grenze zieht der Server, damit
 * Älteres das Gerät gar nicht erst erreicht.
 */
const VISIBLE = `(o.status = 'active'
  OR (o.status = 'closed' AND o.closed_at > $1::timestamptz))`;

const SELECT = `SELECT o.id, o.name, o.started_at, o.closed_at, o.exercise,
    (SELECT count(*)::int FROM incidents i
      WHERE i.frame_operation_id = o.id AND i.closed_at IS NULL) AS open_incidents
  FROM frame_operations o`;

const windowStart = (now: Date) =>
  new Date(now.getTime() - MOBILE_WINDOW_MS).toISOString();

/** Die Rahmeneinsätze der Mobilansicht: laufende vor abgeschlossenen, neueste zuerst. */
export async function listMobileFrameOperations(
  db: Queryable,
  now: Date = new Date(),
): Promise<MobileFrameOperation[]> {
  const { rows } = await db.query<Row>(
    `${SELECT} WHERE ${VISIBLE}
      ORDER BY (o.status = 'active') DESC, o.started_at DESC, o.id`,
    [windowStart(now)],
  );
  return rows.map(toMobileFrameOperation);
}

/** Der Rahmeneinsatz, wenn die Mobilansicht ihn zeigen darf; sonst null. */
export async function findMobileFrameOperation(
  db: Queryable,
  id: string,
  now: Date = new Date(),
): Promise<MobileFrameOperation | null> {
  if (!isUuid(id)) return null;
  const { rows } = await db.query<Row>(
    `${SELECT} WHERE o.id = $2 AND ${VISIBLE}`,
    [windowStart(now), id],
  );
  return rows[0] ? toMobileFrameOperation(rows[0]) : null;
}

/**
 * Ob der Nutzer einen Rahmeneinsatz in der Mobilansicht sieht: Einsatzleiter
 * mobil jeden, alle anderen die, in denen sie mitarbeiten dürfen (Admin und
 * Führung alle, Mitarbeit zugewiesene, die Führung aus der Einteilung ihren).
 */
export async function mayViewMobile(
  db: Queryable,
  user: Pick<AuthenticatedUser, "id" | "role">,
  frameOperationId: string,
): Promise<boolean> {
  if (user.role === "einsatzleiter_mobil") return true;
  return mayWorkInFrameOperation(db, user, frameOperationId);
}

/** Die Rahmeneinsätze der Mobilansicht, die der Nutzer sieht ({@link mayViewMobile}). */
export async function listMobileFrameOperationsOf(
  db: Queryable,
  user: Pick<AuthenticatedUser, "id" | "role">,
  now: Date = new Date(),
): Promise<MobileFrameOperation[]> {
  const all = await listMobileFrameOperations(db, now);
  if (user.role === "einsatzleiter_mobil") return all;
  const visible = await visibleFrameOperationIds(db, user);
  return visible ? all.filter((o) => visible.has(o.id)) : all;
}

/**
 * Für die Endpunkte unter `/m`: der Rahmeneinsatz, wenn die Mobilansicht ihn
 * zeigt und die Sitzung ihn sehen darf ({@link mayViewMobile}); sonst null.
 * Zählt nicht als Nutzung der Sitzung.
 */
export async function frameOperationForMobileSession(
  db: Queryable,
  sessionToken: string | undefined,
  frameOperationId: string,
  now: Date = new Date(),
): Promise<MobileFrameOperation | null> {
  const user = sessionToken
    ? await findUserBySessionToken(db, sessionToken, now)
    : null;
  if (!user || !(await mayViewMobile(db, user, frameOperationId))) return null;
  return findMobileFrameOperation(db, frameOperationId, now);
}

/** Ein offener Einsatz in der Mobilansicht: ohne ETB, ohne Personennamen. */
export interface MobileIncident {
  number: number;
  title: string;
  keyword: string | null;
  address: string | null;
  sectionName: string | null;
  callSigns: string[];
  openedAt: Date;
}

export interface MobileSituation {
  incidents: MobileIncident[];
  vehicles: VehicleTotals;
  /** Die Summe der Stärkemeldungen der Stellen, getrennt von den Fahrzeugen. */
  strength: Total;
}

/** Was die Mobilansicht neben der Lagekarte von einem Rahmeneinsatz zeigt. */
export async function loadMobileSituation(
  db: Db,
  frameOperationId: string,
): Promise<MobileSituation> {
  const vehicles = await listFrameOperationVehicles(db, frameOperationId);
  const sections = new Map(
    (await listSections(db, frameOperationId)).map((s) => [s.id, s.name]),
  );
  const incidents = (await listIncidents(db, frameOperationId))
    .filter((i) => i.status === "open")
    .map((i) => ({
      number: i.number,
      title: i.title,
      keyword: i.keyword,
      address: i.address,
      sectionName: i.sectionId ? (sections.get(i.sectionId) ?? null) : null,
      callSigns: vehicles
        .filter((v) => v.incidentId === i.id)
        .map((v) => v.callSign),
      openedAt: i.openedAt,
    }));
  return {
    incidents,
    vehicles: vehicleTotals(vehicles),
    strength: totalOf(
      byStation(await listStrengthReports(db, frameOperationId)),
    ),
  };
}
