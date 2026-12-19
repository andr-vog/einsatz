import { randomUUID } from "node:crypto";
import { NO_ROUTE } from "@/journal/entry-route";
import type { Db } from "@/server/db/db";
import { appendEntry, type JournalEntry } from "@/server/journal/journal";

/**
 * Ein Nachtrag nach Abschluss: ein Eintrag, den ein Gerät eine Minute vor dem
 * Abschluss des Rahmeneinsatzes offline erfasst hat und der erst jetzt ankommt.
 */
export async function appendLateEntry(
  db: Db,
  frameOperationId: string,
  author = "anna",
): Promise<JournalEntry> {
  const {
    rows: [{ closed_at }],
  } = await db.query<{ closed_at: Date }>(
    "SELECT closed_at FROM frame_operations WHERE id = $1",
    [frameOperationId],
  );
  return db.transaction((tx) =>
    appendEntry(tx, {
      frameOperationId,
      text: "Deich hält",
      type: "manuell",
      author,
      route: NO_ROUTE,
      client: {
        id: randomUUID(),
        recordedAt: new Date(new Date(closed_at).getTime() - 60_000),
      },
    }),
  );
}
