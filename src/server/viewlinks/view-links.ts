import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Db, Queryable } from "@/server/db/db";
import {
  endLiveConnections,
  onLiveConnectionsEnded,
} from "@/server/events/live-connections";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { lockOpenFrameOperation } from "@/server/frame-operations/frame-operations";
import { assertText, assertUuid, ValidationError } from "@/server/validation";
import { formatBerlinShort } from "@/time/berlin-clock";
import {
  MAX_VIEW_LINK_HOURS,
  type ViewLinkState,
  viewLinkState,
} from "@/viewlinks/view-link-state";

export type { ViewLinkState };
export { MAX_VIEW_LINK_HOURS, viewLinkState };

/**
 * Ein Ansichtslink (Spezifikation 03): nur lesender Zugang zur Lagekarte für
 * Mitleser wie die Leitstelle. Er gilt bis zu seinem Ablauf, bis er
 * widerrufen oder der Rahmeneinsatz abgeschlossen wird. Das Token kennt nur,
 * wer den Link bekommen hat; die Datenbank hält seinen SHA-256.
 */
export interface ViewLink {
  id: string;
  frameOperationId: string;
  label: string;
  createdAt: Date;
  createdBy: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedBy: string | null;
}

interface ViewLinkRow {
  id: string;
  frame_operation_id: string;
  label: string;
  created_at: string | Date;
  created_by: string | null;
  expires_at: string | Date;
  revoked_at: string | Date | null;
  revoked_by: string | null;
}

const toViewLink = (row: ViewLinkRow): ViewLink => ({
  id: row.id,
  frameOperationId: row.frame_operation_id,
  label: row.label,
  createdAt: new Date(row.created_at),
  createdBy: row.created_by,
  expiresAt: new Date(row.expires_at),
  revokedAt: row.revoked_at ? new Date(row.revoked_at) : null,
  revokedBy: row.revoked_by,
});

const COLUMNS =
  "id, frame_operation_id, label, created_at, created_by, expires_at, revoked_at, revoked_by";

const MAX_LABEL_LENGTH = 200;

const hash = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

const nameOf = (label: string): string =>
  label.trim() ? `Ansichtslink „${label.trim()}“` : "Ansichtslink";

/** Ein eben erzeugter Ansichtslink mit seinem Token. */
export interface CreatedViewLink extends ViewLink {
  token: string;
}

/**
 * Erzeugt einen Ansichtslink, der `validHours` Stunden gilt (Vorgabe und
 * höchstens 7 Tage). Das Token gibt es nur hier: Wer es nicht weitergibt,
 * kann den Link später nicht mehr kopieren.
 */
export async function createViewLink(
  db: Db,
  input: {
    frameOperationId: string;
    label: string;
    validHours?: number;
    actor?: string | null;
    now?: Date;
  },
): Promise<CreatedViewLink> {
  const validHours = input.validHours ?? MAX_VIEW_LINK_HOURS;
  const actor = input.actor ?? null;
  assertUuid(input.frameOperationId);
  assertText(input.label, "Die Bezeichnung", MAX_LABEL_LENGTH);
  if (
    !Number.isInteger(validHours) ||
    validHours < 1 ||
    validHours > MAX_VIEW_LINK_HOURS
  ) {
    throw new ValidationError(
      `Ein Ansichtslink gilt 1 bis ${MAX_VIEW_LINK_HOURS} Stunden.`,
    );
  }
  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + validHours * 3_600_000);
  const token = randomBytes(32).toString("base64url");
  return db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, input.frameOperationId);
    const { rows } = await tx.query<ViewLinkRow>(
      `INSERT INTO view_links
         (id, frame_operation_id, token_hash, label, created_at, created_by, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${COLUMNS}`,
      [
        randomUUID(),
        input.frameOperationId,
        hash(token),
        input.label,
        now.toISOString(),
        actor,
        expiresAt.toISOString(),
      ],
    );
    await appendLogEntry(tx, {
      frameOperationId: input.frameOperationId,
      kind: "ansichtslink-erzeugt",
      actor,
      text: `${nameOf(input.label)} erzeugt, gültig bis ${formatBerlinShort(expiresAt)}`,
    });
    return { ...toViewLink(rows[0]), token };
  });
}

/** Alle Ansichtslinks eines Rahmeneinsatzes, auch abgelaufene und widerrufene. */
export async function listViewLinks(
  db: Queryable,
  frameOperationId: string,
): Promise<ViewLink[]> {
  const { rows } = await db.query<ViewLinkRow>(
    `SELECT ${COLUMNS} FROM view_links WHERE frame_operation_id = $1
      ORDER BY created_at ASC, id ASC`,
    [frameOperationId],
  );
  return rows.map(toViewLink);
}

/**
 * Widerruft einen Ansichtslink: Wer ihn hat, sieht die Lage sofort nicht
 * mehr, auch eine schon offene Ansicht nicht. Der Link bleibt in der Liste.
 */
export async function revokeViewLink(
  db: Db,
  frameOperationId: string,
  id: string,
  actor: string | null,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(id);
  const tokenHash = await db.transaction(async (tx) => {
    const { rows } = await tx.query<ViewLinkRow & { token_hash: string }>(
      `SELECT ${COLUMNS}, token_hash FROM view_links
        WHERE frame_operation_id = $1 AND id = $2 FOR UPDATE`,
      [frameOperationId, id],
    );
    const link = rows[0];
    if (!link) throw new ValidationError("Ansichtslink nicht gefunden.");
    if (link.revoked_at) {
      throw new ValidationError("Der Ansichtslink ist schon widerrufen.");
    }
    await tx.query(
      "UPDATE view_links SET revoked_at = now(), revoked_by = $2 WHERE id = $1",
      [id, actor],
    );
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "ansichtslink-widerrufen",
      actor,
      text: `${nameOf(link.label)} widerrufen`,
    });
    return link.token_hash;
  });
  endLiveConnections(linkKey(tokenHash));
}

/** Widerruft alle noch nicht widerrufenen Ansichtslinks (beim Abschließen). */
export async function revokeAllViewLinks(
  db: Queryable,
  frameOperationId: string,
  actor: string | null,
): Promise<void> {
  await db.query(
    `UPDATE view_links SET revoked_at = now(), revoked_by = $2
      WHERE frame_operation_id = $1 AND revoked_at IS NULL`,
    [frameOperationId, actor],
  );
}

const linkKey = (tokenHash: string) => `ansichtslink:${tokenHash}`;
const frameOperationKey = (frameOperationId: string) =>
  `ansichtslinks:${frameOperationId}`;

/**
 * Meldet eine offene Live-Verbindung eines Ansichtslinks an: Sie endet
 * sofort, wenn der Link widerrufen oder ihr Rahmeneinsatz abgeschlossen wird.
 * Liefert die Abmeldung.
 */
export function onViewLinkEnded(
  token: string,
  frameOperationId: string,
  end: () => void,
): () => void {
  const offLink = onLiveConnectionsEnded(linkKey(hash(token)), end);
  const offFrameOperation = onLiveConnectionsEnded(
    frameOperationKey(frameOperationId),
    end,
  );
  return () => {
    offLink();
    offFrameOperation();
  };
}

/**
 * Beendet alle offenen Live-Verbindungen der Ansichtslinks eines
 * Rahmeneinsatzes; nach dem Abschluss aufzurufen, wenn er festgeschrieben ist.
 */
export function endViewLinkConnectionsOf(frameOperationId: string): void {
  endLiveConnections(frameOperationKey(frameOperationId));
}

/**
 * Löst einen Ansichtslink-Token auf: liefert den Rahmeneinsatz nur, solange
 * der Link weder abgelaufen noch widerrufen und der Rahmeneinsatz nicht
 * abgeschlossen ist – sonst null („kein Zugang"). Gilt für jede Anfrage und
 * für offene Live-Verbindungen.
 */
export async function resolveViewAccess(
  db: Queryable,
  token: string,
): Promise<{ frameOperationId: string } | null> {
  if (typeof token !== "string" || token === "") return null;
  const { rows } = await db.query<{ frame_operation_id: string }>(
    `SELECT vl.frame_operation_id
       FROM view_links AS vl
       JOIN frame_operations AS o ON vl.frame_operation_id = o.id
      WHERE vl.token_hash = $1 AND vl.revoked_at IS NULL
        AND vl.expires_at > now() AND o.status <> 'closed'`,
    [hash(token)],
  );
  return rows[0] ? { frameOperationId: rows[0].frame_operation_id } : null;
}
