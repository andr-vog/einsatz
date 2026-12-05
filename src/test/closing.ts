import type { Db } from "@/server/db/db";

/**
 * Verlegt das Ende eines abgeschlossenen Rahmeneinsatzes in die
 * Vergangenheit, etwa um Fristen zu prüfen. Die Datenbank lässt das sonst
 * nicht zu (Migration 072); nur der Test geht an ihren Triggern vorbei.
 */
export async function backdateClosing(
  db: Db,
  frameOperationId: string,
  ago: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query("SET LOCAL session_replication_role = replica");
    await tx.query(
      "UPDATE frame_operations SET closed_at = now() - $2::interval WHERE id = $1",
      [frameOperationId, ago],
    );
  });
}
