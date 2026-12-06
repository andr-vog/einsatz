import { Container, Stack, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { currentSessionToken, requireRight } from "@/server/auth/current-user";
import { sessionHasSecondFactor } from "@/server/auth/sessions";
import { getDb } from "@/server/db/pg";
import { readUpdateState } from "@/server/update/app-update";
import { checkForUpdateAction, startUpdateAction } from "./actions";
import { UpdatePanel } from "./UpdatePanel";

/** Updates der App aus dem Admin, nur für Admins. */
export default async function UpdatePage() {
  await requireRight("einstellungen-ändern");
  const token = await currentSessionToken();
  const mayUpdate = token
    ? await sessionHasSecondFactor(getDb(), token)
    : false;
  return (
    <Container size="md" py="lg">
      <Stack>
        <BackLink href="/rahmeneinsaetze" label="Rahmeneinsätze" />
        <Title order={2}>Aktualisierung</Title>
        <UpdatePanel
          initialState={await readUpdateState()}
          mayUpdate={mayUpdate}
          onCheck={checkForUpdateAction}
          onUpdate={startUpdateAction}
        />
      </Stack>
    </Container>
  );
}
