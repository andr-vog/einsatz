import { Container } from "@mantine/core";
import { notFound } from "next/navigation";
import { PatientSecondFactorRequired } from "@/patient-records/DevicePages";
import { RecordLiveView } from "@/patient-records/RecordLiveView";
import { toRecordData } from "@/patient-records/record-data";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { isUuid } from "@/server/db/uuid";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import {
  browserLabel,
  patientContext,
  sessionMaySeePatients,
} from "@/server/patient-records/patient-session";
import { readRecord } from "@/server/patient-records/records";

/**
 * Ein Patientenprotokoll zum Mitlesen für Führung und ELW, live. Jeder
 * Aufruf steht mit Nutzer und Browser im Lesezugriffs-Protokoll; die
 * Die Führungsassistenz sieht bei erhöhter Vertraulichkeit Name und Anschrift nicht.
 */
export default async function PatientenProtokollLesenPage({
  params,
}: {
  params: Promise<{ id: string; nr: string }>;
}) {
  const { id, nr } = await params;
  const user = await requireFrameOperationRight("einsätze-mitarbeiten", id);
  if (!(await sessionMaySeePatients())) return <PatientSecondFactorRequired />;
  if (!isUuid(id) || !/^\d{1,9}$/.test(nr) || !patientRecordsEnabled()) {
    notFound();
  }
  const detail = await readRecord(
    patientContext(),
    { kind: "user", user, frameOperationId: id, browser: await browserLabel() },
    Number(nr),
  );
  if (!detail) notFound();
  return (
    <Container size="md" px="sm" py="md">
      <RecordLiveView
        frameOperationId={id}
        data={toRecordData(detail)}
        now={new Date().toISOString()}
      />
    </Container>
  );
}
