import { Container, Stack, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { requireRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { readAppSettings } from "@/server/settings/app-settings";
import { setTwoFactorForAllAction } from "./actions";
import { SettingsPanel } from "./SettingsPanel";

/** Einstellungen der Anwendung, nur für Admins. */
export default async function SettingsPage() {
  await requireRight("einstellungen-ändern");
  const settings = await readAppSettings(getDb());
  return (
    <Container size="sm" py="lg">
      <Stack>
        <BackLink href="/rahmeneinsaetze" label="Rahmeneinsätze" />
        <Title order={2}>Einstellungen</Title>
        <SettingsPanel
          twoFactorForAll={settings.twoFactorForAll}
          onSetTwoFactorForAll={setTwoFactorForAllAction}
        />
      </Stack>
    </Container>
  );
}
