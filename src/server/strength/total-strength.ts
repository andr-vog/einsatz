import { NO_ROUTE } from "@/journal/entry-route";
import type { Db } from "@/server/db/db";
import { lockJournalOfFrameOperation } from "@/server/frame-operations/frame-operations";
import { appendEntry } from "@/server/journal/journal";
import { assertUuid, ValidationError } from "@/server/validation";
import { formatTotalStrengthText, totalOf } from "@/strength/total";
import { listStrengthReports, type StrengthReport } from "./strength-reports";

/** Schreibt die Summe über die Stellen als „Gesamtstärke gemeldet" ins ETB. */
export async function reportTotalStrength(
  db: Db,
  input: { frameOperationId: string; author: string },
): Promise<void> {
  assertUuid(input.frameOperationId);
  await db.transaction(async (tx) => {
    // Erst die Rahmeneinsatz-Sperre, dann die Summe: eine Meldung, die vor diesem
    // Eintrag ins ETB kommt, ist so auch in ihm enthalten.
    await lockJournalOfFrameOperation(tx, input.frameOperationId);
    const reports = await listStrengthReports(tx, input.frameOperationId);
    if (!reports.some((r) => r.state === "gueltig")) {
      throw new ValidationError("Es gibt noch keine gültige Stärkemeldung.");
    }
    await appendEntry(tx, {
      frameOperationId: input.frameOperationId,
      text: formatTotalStrengthText(totalOf(byStation(reports))),
      type: "gesamtstärke-gemeldet",
      author: input.author,
      route: NO_ROUTE,
    });
  });
}

/** Die Meldungen je Stelle, für {@link totalOf}. */
export function byStation(reports: StrengthReport[]): StrengthReport[][] {
  const grouped = new Map<string, StrengthReport[]>();
  for (const report of reports) {
    grouped.set(report.stationId, [
      ...(grouped.get(report.stationId) ?? []),
      report,
    ]);
  }
  return [...grouped.values()];
}
