import { createHash, randomInt } from "node:crypto";
import type { Queryable } from "@/server/db/db";

export const RECOVERY_CODE_COUNT = 10;

/** Ohne 0/O und 1/I, damit sich nichts verwechseln lässt; 10 Zeichen ≈ 50 Bit. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 10;

const normalize = (code: string) => code.replace(/[\s-]/g, "").toUpperCase();

/** Genug Zufall, dass ein einfacher Hash reicht (wie beim Sitzungs-Token). */
const hashCode = (code: string) =>
  createHash("sha256").update(normalize(code)).digest("hex");

function newCode(): string {
  const chars = Array.from(
    { length: CODE_LENGTH },
    () => ALPHABET[randomInt(ALPHABET.length)],
  ).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
}

/**
 * Ersetzt alle Wiederherstellungscodes eines Nutzers durch zehn neue und
 * liefert sie im Klartext, zum einmaligen Anzeigen; gespeichert wird nur ihr
 * Hash.
 */
export async function replaceRecoveryCodes(
  db: Queryable,
  userId: string,
): Promise<string[]> {
  const codes = new Set<string>();
  while (codes.size < RECOVERY_CODE_COUNT) codes.add(newCode());
  await db.query("DELETE FROM recovery_codes WHERE user_id = $1", [userId]);
  await db.query(
    `INSERT INTO recovery_codes (user_id, code_hash)
     SELECT $1, unnest($2::text[])`,
    [userId, [...codes].map(hashCode)],
  );
  return [...codes];
}

/** Entwertet einen unbenutzten Code des Nutzers; liefert, ob es ihn gab. */
export async function redeemRecoveryCode(
  db: Queryable,
  userId: string,
  code: string,
): Promise<boolean> {
  if (typeof code !== "string" || normalize(code).length !== CODE_LENGTH) {
    return false;
  }
  const { rows } = await db.query(
    `UPDATE recovery_codes SET used_at = now()
      WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
      RETURNING 1`,
    [userId, hashCode(code)],
  );
  return rows.length > 0;
}

/** Wie viele unbenutzte Codes der Nutzer noch hat. */
export async function countRecoveryCodes(
  db: Queryable,
  userId: string,
): Promise<number> {
  const { rows } = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM recovery_codes
      WHERE user_id = $1 AND used_at IS NULL`,
    [userId],
  );
  return rows[0].count;
}

/** Löscht alle Codes, etwa wenn TOTP abgeschaltet oder zurückgesetzt wird. */
export async function deleteRecoveryCodes(
  db: Queryable,
  userId: string,
): Promise<void> {
  await db.query("DELETE FROM recovery_codes WHERE user_id = $1", [userId]);
}
