import { requireRight } from "@/server/auth/current-user";
import { readUpdateState } from "@/server/update/app-update";

/**
 * Der Stand des Update-Dienstes als JSON, für die Seite „Aktualisierung“,
 * solange ein Update läuft. Eine Route statt einer Server Action: Nach dem
 * Neustart kennt der neue Server die Actions der alten Seite nicht mehr, eine
 * Route antwortet weiter.
 */
export async function GET() {
  await requireRight("einstellungen-ändern");
  return Response.json(await readUpdateState(), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
