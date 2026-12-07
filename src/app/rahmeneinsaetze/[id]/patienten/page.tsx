import { Stack, Title } from "@mantine/core";
import { notFound } from "next/navigation";
import { stepUpProps } from "@/app/h/step-up-props";
import {
  PatientSecondFactorRequired,
  PatientSecondFactorStepUp,
} from "@/patient-records/DevicePages";
import { PatientOverview } from "@/patient-records/PatientOverview";
import { toRecordListItem } from "@/patient-records/record-data";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { hasRight } from "@/server/auth/permissions";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { listAnnouncements } from "@/server/patient-records/announcements";
import { readFramePatientSettings } from "@/server/patient-records/frame-settings";
import {
  getPatientDb,
  patientRecordsEnabled,
} from "@/server/patient-records/patient-db";
import {
  patientContext,
  sessionMaySeePatients,
} from "@/server/patient-records/patient-session";
import { uhsBoard } from "@/server/patient-records/placements";
import { listRecordArchives } from "@/server/patient-records/record-archives";
import {
  listRecords,
  userReadsRecords,
} from "@/server/patient-records/records";
import { listStations } from "@/server/strength/stations";
import { listHandedIncidents } from "@/server/uhs/uhs-handovers";
import { listUhsSections } from "@/server/uhs/uhs-sections";
import { toAnnouncedItem, toBoardItem, toHandedItem } from "@/uhs/board-item";
import { UhsBoard } from "@/uhs/UhsBoard";
import {
  createRecordArchivesAction,
  saveFramePatientSettingsAction,
} from "../patient-actions";
import {
  createUhsSectionAsLeadAction,
  moveUhsSectionAsLeadAction,
  retireUhsSectionAsLeadAction,
  updateUhsSectionAsLeadAction,
} from "../uhs-section-actions";

/**
 * Die Patientenprotokolle eines Rahmeneinsatzes für Führung und ELW: die
 * Liste ohne Inhalte, für Admin und Führung die Zugänge und die Einstellungen
 * des Rahmeneinsatzes, nach dem Ende statt ihrer die Ablage als PDF/A. Kein Lesezugriff im Sinne des
 * Lesezugriffs-Protokolls; den hat erst das Herunterladen.
 */
export default async function PatientenUebersichtPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireFrameOperationRight("einsätze-mitarbeiten", id);
  if (!(await sessionMaySeePatients())) {
    // Die Führung aus der Einteilung bestätigt sich ohne neue Anmeldung.
    return user.role === "helfer" ? (
      <PatientSecondFactorStepUp
        back={`/rahmeneinsaetze/${id}`}
        {...(await stepUpProps(getDb(), user.id))}
      />
    ) : (
      <PatientSecondFactorRequired />
    );
  }
  if (!isUuid(id) || !patientRecordsEnabled()) notFound();
  const db = getDb();
  const frameOperation = await getFrameOperation(db, id);
  if (!frameOperation) notFound();
  const closed = frameOperation.status === "closed";
  const records = await listRecords(patientContext(), {
    kind: "user",
    user,
    frameOperationId: id,
    browser: "",
  });
  const leads = hasRight(user.role, "einsätze-führen") && !closed;
  const settings = leads ? await readFramePatientSettings(db, id) : null;
  const archives =
    closed && userReadsRecords(user.role, true)
      ? await listRecordArchives(getPatientDb(), id)
      : null;
  const uhs = closed
    ? []
    : (await listStations(db, id)).filter((s) => s.kind === "uhs");
  const sections = uhs.length ? await listUhsSections(db, id) : [];
  const boards = await Promise.all(
    uhs.map(async (station) => ({
      station,
      sections: sections.filter((s) => s.stationId === station.id),
      records: await uhsBoard(getPatientDb(), id, station.id),
      announced: [
        ...(await listAnnouncements(getPatientDb(), id, station.id)).map(
          toAnnouncedItem,
        ),
        ...(await listHandedIncidents(db, id, station.id)).map(toHandedItem),
      ],
    })),
  );

  return (
    <PatientOverview
      frameOperationId={id}
      frameOperationName={frameOperation.name}
      records={records.map(toRecordListItem)}
      canRead={userReadsRecords(user.role, closed)}
      uhsBoards={boards.map(({ station, sections, records, announced }) => (
        <Stack key={station.id} gap={4}>
          <Title order={2} size="h4">
            {station.name}
          </Title>
          <UhsBoard
            sections={sections.map(({ id, name, places, color }) => ({
              id,
              name,
              places,
              color,
            }))}
            records={records.map(toBoardItem)}
            announced={announced}
            hrefBase={`/rahmeneinsaetze/${id}/patienten/`}
            manage={
              leads
                ? {
                    onCreate: createUhsSectionAsLeadAction.bind(
                      null,
                      station.id,
                    ),
                    onUpdate: updateUhsSectionAsLeadAction,
                    onMove: moveUhsSectionAsLeadAction,
                    onRetire: retireUhsSectionAsLeadAction,
                  }
                : undefined
            }
          />
        </Stack>
      ))}
      ablage={
        archives
          ? {
              archives: archives.map((a) => ({
                number: a.number,
                href: `/rahmeneinsaetze/${id}/patienten/${a.number}/pdf`,
                sha256: a.sha256,
                size: a.size,
              })),
              missing: records.length - archives.length,
              zipHref: `/rahmeneinsaetze/${id}/patienten/ablage`,
              onCreateMissing: createRecordArchivesAction.bind(null, id),
            }
          : null
      }
      settings={
        settings && {
          settings,
          onSave: saveFramePatientSettingsAction.bind(null, id),
        }
      }
      showAccessHint={leads}
    />
  );
}
