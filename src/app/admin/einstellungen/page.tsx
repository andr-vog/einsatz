import { Container, Stack, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { currentSessionToken, requireRight } from "@/server/auth/current-user";
import { sessionHasSecondFactor } from "@/server/auth/sessions";
import { getDb } from "@/server/db/pg";
import { listServiceKeys } from "@/server/settings/service-keys";
import { clearServiceKeyAction, setServiceKeyAction } from "./actions";
import { ServiceKeysPanel } from "./ServiceKeysPanel";

/** Einstellungen der Anwendung, nur für Admins. */
export default async function SettingsPage() {
  await requireRight("einstellungen-ändern");
  const db = getDb();
  const token = await currentSessionToken();
  const mayEditKeys = token ? await sessionHasSecondFactor(db, token) : false;
  return (
    <Container size="sm" py="lg">
      <Stack>
        <BackLink href="/admin" label="Datenversorgung" />
        <Title order={2}>Einstellungen</Title>
        <ServiceKeysPanel
          keys={await listServiceKeys(db)}
          mayEdit={mayEditKeys}
          onSet={setServiceKeyAction}
          onClear={clearServiceKeyAction}
        />
      </Stack>
    </Container>
  );
}
