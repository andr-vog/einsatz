import { Container, Stack, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { currentSessionToken, requireRight } from "@/server/auth/current-user";
import { sessionHasSecondFactor } from "@/server/auth/sessions";
import { getDb } from "@/server/db/pg";
import { readAppSettings } from "@/server/settings/app-settings";
import { listServiceKeys } from "@/server/settings/service-keys";
import {
  clearServiceKeyAction,
  setServiceKeyAction,
  setTwoFactorForAllAction,
} from "./actions";
import { ServiceKeysPanel } from "./ServiceKeysPanel";
import { SettingsPanel } from "./SettingsPanel";

/** Einstellungen der Anwendung, nur für Admins. */
export default async function SettingsPage() {
  await requireRight("einstellungen-ändern");
  const db = getDb();
  const settings = await readAppSettings(db);
  const token = await currentSessionToken();
  const mayEditKeys = token ? await sessionHasSecondFactor(db, token) : false;
  return (
    <Container size="sm" py="lg">
      <Stack>
        <BackLink href="/rahmeneinsaetze" label="Rahmeneinsätze" />
        <Title order={2}>Einstellungen</Title>
        <SettingsPanel
          twoFactorForAll={settings.twoFactorForAll}
          onSetTwoFactorForAll={setTwoFactorForAllAction}
        />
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
