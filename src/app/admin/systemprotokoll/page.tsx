import { Container, Stack, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { requireRight } from "@/server/auth/current-user";
import { loadSystemLogAction } from "./actions";
import { SystemLogPanel } from "./SystemLogPanel";

/** Das Systemprotokoll: Anmeldungen, Nutzerkonten, Stammdaten; nur für Admins. */
export default async function SystemLogPage() {
  await requireRight("systemprotokoll-lesen");
  const { page } = await loadSystemLogAction("alle", null);
  return (
    <Container size="lg" py="lg">
      <Stack>
        <BackLink href="/rahmeneinsaetze" label="Rahmeneinsätze" />
        <Title order={2}>Systemprotokoll</Title>
        <SystemLogPanel
          initialPage={page ?? { entries: [], hasMore: false }}
          onLoad={loadSystemLogAction}
        />
      </Stack>
    </Container>
  );
}
