import { Container, Stack, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { requireRight } from "@/server/auth/current-user";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import { DataSupply } from "./DataSupply";

/** Die Datenversorgung: die Verwaltung an einem Ort, nur für Admins. */
export default async function DataSupplyPage() {
  await requireRight("einstellungen-ändern");
  return (
    <Container size="lg" py="lg">
      <Stack>
        <BackLink href="/uebersicht" label="Lageführung" />
        <Title order={2}>Datenversorgung</Title>
        <DataSupply patientDisclosure={patientRecordsEnabled()} />
      </Stack>
    </Container>
  );
}
