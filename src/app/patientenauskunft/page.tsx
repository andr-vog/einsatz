import { Container, Stack, Text, Title } from "@mantine/core";
import { notFound } from "next/navigation";
import { BackLink } from "@/app/BackLink";
import { PatientSecondFactorRequired } from "@/patient-records/DevicePages";
import { DisclosureSearch } from "@/patient-records/DisclosureSearch";
import { requireRight } from "@/server/auth/current-user";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import { sessionMaySeePatients } from "@/server/patient-records/patient-session";
import { searchPatientRecordsAction } from "./actions";

/**
 * Auskunft an Patienten (Spezifikation 20, Entscheidung 13): Admin und
 * Führung suchen die Protokolle eines Patienten über alle Rahmeneinsätze und
 * laden je Protokoll die Auskunft mit Inhalt und Lesezugriffen herunter.
 */
export default async function PatientenAuskunftPage() {
  await requireRight("einsätze-führen");
  if (!(await sessionMaySeePatients())) return <PatientSecondFactorRequired />;
  if (!patientRecordsEnabled()) notFound();
  return (
    <Container size="md" py="lg">
      <Stack>
        <BackLink href="/rahmeneinsaetze" label="Rahmeneinsätze" />
        <Title order={2}>Patientenauskunft</Title>
        <Text size="sm" c="dimmed">
          Für die Auskunft an einen Patienten über die zu ihm gespeicherten
          Daten. Jeder angezeigte Treffer und jede heruntergeladene Auskunft
          steht im Lesezugriffs-Protokoll, die Suche ohne Suchbegriff im
          Systemprotokoll. Ein Admin findet nur Protokolle beendeter
          Rahmeneinsätze. Berichtigungen nur als Nachtrag.
        </Text>
        <DisclosureSearch onSearch={searchPatientRecordsAction} />
      </Stack>
    </Container>
  );
}
