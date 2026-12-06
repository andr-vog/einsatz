import { Alert, Container, Stack, Text, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { requireRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import {
  listPatientRecordTemplates,
  readPatientRecordSettings,
} from "@/server/patient-records/templates";
import { listUhsSectionTemplates } from "@/server/uhs/uhs-sections";
import { UhsSectionTemplatesPanel } from "@/uhs/UhsSectionTemplatesPanel";
import {
  savePatientRecordTextAction,
  saveUhsSectionTemplatesAction,
  setPatientOrganizationAction,
  setPatientStatisticsAction,
} from "./actions";
import { PatientRecordSettingsPanel } from "./PatientRecordSettingsPanel";
import { TemplateList } from "./TemplateList";

/** Protokollvorlagen und Einstellungen des Patientenprotokolls, nur für Admins. */
export default async function PatientRecordTemplatesPage() {
  await requireRight("einstellungen-ändern");
  const db = getDb();
  const templates = await listPatientRecordTemplates(db);
  const settings = await readPatientRecordSettings(db);
  const uhsSections = await listUhsSectionTemplates(db);
  return (
    <Container size="md" py="lg">
      <Stack>
        <BackLink href="/admin" label="Datenversorgung" />
        <Title order={2}>Patientenprotokoll</Title>
        {!patientRecordsEnabled() && (
          <Alert color="yellow" title="Noch nicht eingerichtet">
            Ohne PATIENT_DATABASE_URL lassen sich keine Protokolle erfassen.
            Vorlagen und Texte lassen sich trotzdem schon vorbereiten.
          </Alert>
        )}
        <Text size="sm" c="dimmed">
          Die Vorlagen gelten für alle Rahmeneinsätze. Ein Protokoll behält die
          Fassung, mit der es angelegt wurde.
        </Text>
        <TemplateList templates={templates} />
        <PatientRecordSettingsPanel
          organization={settings.organization}
          statistics={settings.statistics}
          texts={settings.texts}
          onSetOrganization={setPatientOrganizationAction}
          onSaveText={savePatientRecordTextAction}
          onSetStatistics={setPatientStatisticsAction}
        />
        <UhsSectionTemplatesPanel
          sections={uhsSections.map(({ name, places, color }) => ({
            name,
            places,
            color,
          }))}
          onSave={saveUhsSectionTemplatesAction}
        />
      </Stack>
    </Container>
  );
}
