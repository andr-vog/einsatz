import type { Queryable } from "@/server/db/db";
import { listAnnouncements } from "@/server/patient-records/announcements";
import { countUhsOccupancy } from "@/server/patient-records/placements";
import { listStations } from "@/server/strength/stations";
import type { UhsStationOccupancy } from "@/uhs/uhs-section";
import { listHandedIncidents } from "./uhs-handovers";
import { listUhsSections } from "./uhs-sections";

/**
 * Das Lagebild der UHS eines Rahmeneinsatzes (Spezifikation 22, Entscheidung
 * 6): je UHS die Zahl der Patienten, angekündigt, im Eingang und je Bereich. Nur Zahlen;
 * Zählen ist kein Lesezugriff. Ohne Patientenprotokoll (`pdb` null) leer.
 */
export async function loadUhsOccupancy(
  db: Queryable,
  pdb: Queryable | null,
  frameOperationId: string,
): Promise<Map<string, UhsStationOccupancy>> {
  if (!pdb) return new Map();
  const stations = (await listStations(db, frameOperationId)).filter(
    (s) => s.kind === "uhs",
  );
  if (stations.length === 0) return new Map();
  const sections = await listUhsSections(db, frameOperationId);
  const counts = await countUhsOccupancy(pdb, frameOperationId);
  const announcements = await listAnnouncements(pdb, frameOperationId);
  const handed = await listHandedIncidents(db, frameOperationId);
  return new Map(
    stations.map((station) => {
      const count = counts.find((c) => c.stationId === station.id);
      return [
        station.id,
        {
          name: station.name,
          patients: count?.total ?? 0,
          announced:
            announcements.filter((a) => a.stationId === station.id).length +
            handed.filter((h) => h.stationId === station.id).length,
          entrance: count?.entrance ?? 0,
          sections: sections
            .filter((s) => s.stationId === station.id)
            .map((s) => ({
              name: s.name,
              count: count?.sections[s.id] ?? 0,
              places: s.places,
            })),
        },
      ];
    }),
  );
}
