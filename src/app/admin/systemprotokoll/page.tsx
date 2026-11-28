import { Container, Stack, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { requireRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { SystemLogPanel } from "./SystemLogPanel";

/** Das Systemprotokoll: Anmeldungen, Nutzerkonten, Stammdaten; nur für Admins. */
export default async function SystemLogPage() {
  await requireRight("systemprotokoll-lesen");
  const entries = (await listSystemLogEntries(getDb())).map((e) => ({
    id: e.id,
    occurredAt: e.occurredAt.toISOString(),
    actor: e.actor,
    text: e.text,
    ip: e.ip,
  }));
  return (
    <Container size="lg" py="lg">
      <Stack>
        <BackLink href="/operations" label="Einsätze" />
        <Title order={2}>Systemprotokoll</Title>
        <SystemLogPanel entries={entries} />
      </Stack>
    </Container>
  );
}
