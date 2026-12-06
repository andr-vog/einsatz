import type { Queryable } from "@/server/db/db";
import { isUuid } from "@/server/db/uuid";
import { isMember } from "./frame-operation-members";
import type { AuthenticatedUser, Role } from "./users";

/** Alle Rollen, in der Reihenfolge, in der die Oberfläche sie anbietet. */
export const ROLES = [
  "admin",
  "fuehrung",
  "mitarbeit",
  "einsatzleiter_mobil",
  "helfer",
] as const satisfies readonly Role[];

const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  fuehrung: "Führung",
  mitarbeit: "Mitarbeit",
  einsatzleiter_mobil: "Einsatzleiter mobil",
  helfer: "Helfer",
};

export const roleLabel = (role: Role): string => ROLE_LABELS[role];

export const isRole = (value: unknown): value is Role =>
  typeof value === "string" && (ROLES as readonly string[]).includes(value);

/**
 * Was eine Rolle in der vollen Anwendung darf. „einsätze-mitarbeiten“ heißt
 * für Mitarbeit: nur in zugewiesenen Rahmeneinsätzen ({@link mayWorkInFrameOperation}).
 * Einsatzleiter mobil hat hier kein Recht; die Mobilansicht unter `/m` prüft
 * ihre Rolle selbst.
 */
const RIGHTS = {
  "nutzer-verwalten": ["admin"],
  "systemprotokoll-lesen": ["admin"],
  "einstellungen-ändern": ["admin"],
  "stammdaten-pflegen": ["admin", "fuehrung"],
  /** Helfer anlegen, einladen, Registrierungen zuordnen, Helfer deaktivieren (Spez. 24). */
  "helfer-verwalten": ["admin", "fuehrung"],
  /** Rahmeneinsätze anlegen, abschließen, wieder öffnen; Ansichtslinks, Traccar, Zuweisung. */
  "einsätze-führen": ["admin", "fuehrung"],
  /** Rahmeneinsatz ansehen; ETB, Stärke, Lagekarte. */
  "einsätze-mitarbeiten": ["admin", "fuehrung", "mitarbeit"],
} as const satisfies Record<string, readonly Role[]>;

export type Right = keyof typeof RIGHTS;

export function hasRight(role: Role, right: Right): boolean {
  return (RIGHTS[right] as readonly Role[]).includes(role);
}

/** Ob die Rolle jeden Rahmeneinsatz sieht, statt nur zugewiesene. */
export const seesAllFrameOperations = (role: Role): boolean =>
  hasRight(role, "einsätze-führen");

/**
 * Ob der Nutzer in diesem Rahmeneinsatz mitarbeiten darf: Admin und Führung in
 * jedem, Mitarbeit nur in zugewiesenen, sonst niemand.
 */
export async function mayWorkInFrameOperation(
  db: Queryable,
  user: AuthenticatedUser,
  frameOperationId: string,
): Promise<boolean> {
  if (!hasRight(user.role, "einsätze-mitarbeiten")) return false;
  if (seesAllFrameOperations(user.role)) return true;
  return isUuid(frameOperationId) && isMember(db, frameOperationId, user.id);
}
