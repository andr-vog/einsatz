import { redirect } from "next/navigation";
import { loadReadOnlySituationMap } from "@/app/read-only-situation-map";
import { MobileSituationView } from "@/mobile/MobileSituationView";
import { SessionEndReload } from "@/mobile/SessionEndReload";
import {
  currentSessionEnd,
  requireEinsatzleiterMobil,
} from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import {
  findMobileFrameOperation,
  loadMobileSituation,
} from "@/server/mobile/mobile-view";
import {
  getPatientDb,
  patientRecordsEnabled,
} from "@/server/patient-records/patient-db";
import { countRecords } from "@/server/patient-records/records";
import { loadUhsOccupancy } from "@/server/uhs/uhs-situation";

/**
 * Ein Rahmeneinsatz in der Mobilansicht. Einen, den sie nicht (mehr) zeigt,
 * gibt es hier nicht: zurück zur Übersicht.
 */
export default async function MobileFrameOperationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireEinsatzleiterMobil();
  const { id } = await params;
  const db = getDb();
  const frameOperation = await findMobileFrameOperation(db, id);
  const map =
    frameOperation &&
    (await loadReadOnlySituationMap(db, frameOperation.id, "/m", id));
  if (!frameOperation || !map) redirect("/m");
  const pdb = patientRecordsEnabled() ? getPatientDb() : null;
  return (
    <>
      <SessionEndReload endsAt={await currentSessionEnd()} />
      <MobileSituationView
        {...map}
        name={frameOperation.name}
        closedAt={frameOperation.closedAt}
        exercise={frameOperation.exercise}
        situation={await loadMobileSituation(db, frameOperation.id)}
        patients={pdb && (await countRecords(pdb, frameOperation.id))}
        uhs={[
          ...(
            await loadUhsOccupancy(
              db,
              frameOperation.closedAt ? null : pdb,
              frameOperation.id,
            )
          ).values(),
        ]}
      />
    </>
  );
}
