import type { Db } from "@/server/db/db";
import { removeAllDeviceLinks } from "@/server/mapsymbols/map-symbols";
import { appendLogEntry } from "@/server/operationlog/operation-log";
import { assertUuid, ValidationError } from "@/server/validation";

/**
 * Schaltet die Gerätelinks eines Einsatzes ein oder aus und hält das im
 * technischen Einsatzprotokoll fest. Ausschalten entfernt alle Gerätelinks;
 * ihre Kartenzeichen sind danach wieder manuell verortet. Ändert sich nichts,
 * wird auch nichts protokolliert.
 */
export async function setDeviceLinksEnabled(
  db: Db,
  operationId: string,
  enabled: boolean,
  actor: string,
): Promise<void> {
  assertUuid(operationId);
  if (typeof enabled !== "boolean") {
    throw new ValidationError("Ungültige Einstellung.");
  }
  await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ device_links_enabled: boolean }>(
      "SELECT device_links_enabled FROM operations WHERE id = $1 FOR UPDATE",
      [operationId],
    );
    if (!rows[0]) throw new ValidationError("Einsatz nicht gefunden.");
    if (rows[0].device_links_enabled === enabled) return;
    await tx.query(
      "UPDATE operations SET device_links_enabled = $2 WHERE id = $1",
      [operationId, enabled],
    );
    let text = "Gerätelinks eingeschaltet";
    if (!enabled) {
      const removed = await removeAllDeviceLinks(tx, operationId);
      text = `Gerätelinks ausgeschaltet, ${removed} ${removed === 1 ? "Gerätelink" : "Gerätelinks"} entfernt`;
    }
    await appendLogEntry(tx, {
      operationId,
      kind: enabled ? "gerätelinks-eingeschaltet" : "gerätelinks-ausgeschaltet",
      actor,
      text,
    });
  });
}
