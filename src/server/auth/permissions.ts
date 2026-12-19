import type { Queryable } from "@/server/db/db";
import { isUuid } from "@/server/db/uuid";
import { allocationOf } from "@/server/devices/device-allocations";
import type { AccountRole, AuthenticatedUser, Role } from "./users";

/** Alle Rollen, in der Reihenfolge, in der die Oberfläche sie anbietet. */
export const ROLES = [
  "admin",
  "fuehrung",
  "helfer",
  "funktion",
] as const satisfies readonly Role[];

const ROLE_LABELS: Record<AccountRole, string> = {
  admin: "Admin",
  fuehrung: "Führung",
  mitarbeit: "Mitarbeit",
  einsatzleiter_mobil: "Einsatzleiter mobil",
  helfer: "Helfer",
  funktion: "Funktionskonto",
};

export const roleLabel = (role: AccountRole): string => ROLE_LABELS[role];

export const isRole = (value: unknown): value is Role =>
  typeof value === "string" && (ROLES as readonly string[]).includes(value);

/**
 * Was eine Rolle in der vollen Anwendung darf. Helfer und Funktionskonten
 * haben hier kein Recht aus der Rolle; was sie in einem Rahmeneinsatz dürfen,
 * gibt ihre Einteilung bzw. Zuteilung ({@link mayInFrameOperation}).
 */
const RIGHTS = {
  "nutzer-verwalten": ["admin"],
  "systemprotokoll-lesen": ["admin"],
  "einstellungen-ändern": ["admin"],
  "stammdaten-pflegen": ["admin", "fuehrung"],
  /** Helfer anlegen, einladen, Registrierungen zuordnen, Helfer deaktivieren (Spez. 24). */
  "helfer-verwalten": ["admin", "fuehrung"],
  /** Rahmeneinsätze anlegen, abschließen, wieder öffnen; Fahrzeuge, Traccar. */
  "einsätze-führen": ["admin", "fuehrung"],
  /**
   * Im Rahmeneinsatz einteilen, Registrierungs-QR zeigen, Ansichtslinks
   * ausgeben (Spez. 24). Dazu im eigenen Rahmeneinsatz die Einsatzleitung
   * aus der Einteilung ({@link mayInFrameOperation}).
   */
  "einsatz-leiten": ["admin", "fuehrung"],
  /** Rahmeneinsatz ansehen; ETB, Stärke, Lagekarte. */
  "einsätze-mitarbeiten": ["admin", "fuehrung"],
  /**
   * Die Lage nur ansehen: Dashboard und Live-Strom. Wer mitarbeitet, darf es
   * ohnehin; dazu eine Anzeige in dem Rahmeneinsatz, dem sie zugeteilt ist
   * ({@link mayInFrameOperation}).
   */
  "lage-ansehen": ["admin", "fuehrung"],
} as const satisfies Record<string, readonly Role[]>;

export type Right = keyof typeof RIGHTS;

export function hasRight(role: Role, right: Right): boolean {
  return (RIGHTS[right] as readonly Role[]).includes(role);
}

/** Ob die Rolle jeden Rahmeneinsatz sieht, statt nur die ihrer Einteilung. */
export const seesAllFrameOperations = (role: Role): boolean =>
  hasRight(role, "einsätze-führen");

/**
 * Was die Einteilung in die Führung in ihrem Rahmeneinsatz gibt (Spez. 24):
 * Die Führungsassistenz arbeitet mit (ETB, Stärke, Lagekarte, Fahrzeugstatus), die Einsatzleitung teilt
 * zudem ein, zeigt den Registrierungs-QR und gibt Ansichtslinks aus. Alles
 * Weitere (Rahmeneinsatz abschließen, Fahrzeuge, Traccar) bleibt bei Admin und
 * Führung.
 */
const LEAD_FUNCTION_RIGHTS: Record<LeadFunction, readonly Right[]> = {
  einsatzleitung: ["einsätze-mitarbeiten", "einsatz-leiten", "lage-ansehen"],
  fuehrungsassistenz: ["einsätze-mitarbeiten", "lage-ansehen"],
};

type LeadFunction = "einsatzleitung" | "fuehrungsassistenz";

/**
 * Die Funktion des Nutzers in der Führung dieses Rahmeneinsatzes, solange
 * die Einteilung offen ist und der Rahmeneinsatz nicht abgeschlossen; sonst
 * null.
 */
export async function leadFunctionIn(
  db: Queryable,
  frameOperationId: string,
  userId: string,
): Promise<LeadFunction | null> {
  if (!isUuid(frameOperationId)) return null;
  const { rows } = await db.query<{ function: LeadFunction }>(
    `SELECT a.function FROM assignments a
       JOIN frame_operations f ON f.id = a.frame_operation_id
      WHERE a.frame_operation_id = $1 AND a.user_id = $2
        AND a.place = 'fuehrung' AND a.ended_at IS NULL
        AND f.status <> 'closed'`,
    [frameOperationId, userId],
  );
  return rows[0]?.function ?? null;
}

/**
 * Die Rahmeneinsätze, in deren Führung der Nutzer gerade eingeteilt ist
 * (offen, nicht abgeschlossen).
 */
export async function frameOperationIdsLedBy(
  db: Queryable,
  userId: string,
): Promise<string[]> {
  const { rows } = await db.query<{ frame_operation_id: string }>(
    `SELECT a.frame_operation_id FROM assignments a
       JOIN frame_operations f ON f.id = a.frame_operation_id
      WHERE a.user_id = $1 AND a.place = 'fuehrung' AND a.ended_at IS NULL
        AND f.status <> 'closed'`,
    [userId],
  );
  return rows.map((r) => r.frame_operation_id);
}

/**
 * Die Rahmeneinsätze, die der Nutzer in der vollen Anwendung sieht: `null`
 * heißt alle (Admin, Führung); sonst die, in deren Führung er eingeteilt ist.
 */
export async function visibleFrameOperationIds(
  db: Queryable,
  user: Pick<AuthenticatedUser, "id" | "role">,
): Promise<Set<string> | null> {
  if (seesAllFrameOperations(user.role)) return null;
  return new Set(await frameOperationIdsLedBy(db, user.id));
}

/**
 * Ob der Nutzer ein Recht in diesem Rahmeneinsatz hat: Admin und Führung in
 * jedem, wie ihre Rolle es gibt; wer in die Führung des Rahmeneinsatzes
 * eingeteilt ist, was seine Funktion gibt ({@link LEAD_FUNCTION_RIGHTS}); ein
 * Funktionskonto die Lage seiner Zuteilung; sonst niemand.
 */
export async function mayInFrameOperation(
  db: Queryable,
  user: Pick<AuthenticatedUser, "id" | "role">,
  right: Right,
  frameOperationId: string,
): Promise<boolean> {
  if (seesAllFrameOperations(user.role)) return hasRight(user.role, right);
  if (!isUuid(frameOperationId)) return false;
  if (user.role === "funktion") {
    return (
      right === "lage-ansehen" &&
      (await allocationOf(db, user.id))?.frameOperationId === frameOperationId
    );
  }
  const lead = await leadFunctionIn(db, frameOperationId, user.id);
  return lead !== null && LEAD_FUNCTION_RIGHTS[lead].includes(right);
}

/**
 * Ob der Nutzer bis zum Abschluss dieses abgeschlossenen Rahmeneinsatzes in
 * seiner Führung eingeteilt war: Dann darf er offline vor dem Abschluss
 * Erfasstes noch nachtragen (Nachtrag nach Abschluss). Die Einteilung endet
 * mit dem Abschluss, also nicht vor `closed_at`.
 */
export async function wasLeadingAtClose(
  db: Queryable,
  userId: string,
  frameOperationId: string,
): Promise<boolean> {
  if (!isUuid(frameOperationId)) return false;
  const { rows } = await db.query(
    `SELECT 1 FROM assignments a
       JOIN frame_operations f ON f.id = a.frame_operation_id
      WHERE a.frame_operation_id = $1 AND a.user_id = $2
        AND a.place = 'fuehrung' AND f.status = 'closed'
        AND a.ended_at >= f.closed_at`,
    [frameOperationId, userId],
  );
  return rows.length > 0;
}

/** Ob der Nutzer in diesem Rahmeneinsatz mitarbeiten darf ({@link mayInFrameOperation}). */
export const mayWorkInFrameOperation = (
  db: Queryable,
  user: Pick<AuthenticatedUser, "id" | "role">,
  frameOperationId: string,
): Promise<boolean> =>
  mayInFrameOperation(db, user, "einsätze-mitarbeiten", frameOperationId);
