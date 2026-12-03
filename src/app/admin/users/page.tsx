import { Container, Stack, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { requireAdmin } from "@/server/auth/current-user";
import { listUsers } from "@/server/auth/users";
import { getDb } from "@/server/db/pg";
import {
  createAccountAction,
  createSetupLinkAction,
  resetPasswordAction,
  resetTwoFactorAction,
  setAccountActiveAction,
  setRoleAction,
  unlockAccountAction,
} from "./actions";
import { type AccountSummary, UserAdminPanel } from "./UserAdminPanel";

export default async function UsersAdminPage() {
  const admin = await requireAdmin();
  const accounts: AccountSummary[] = (await listUsers(getDb())).map((u) => ({
    id: u.id,
    username: u.username,
    role: u.role,
    active: u.active,
    lockedUntil: u.lockedUntil?.toISOString() ?? null,
    twoFactor: u.twoFactor,
  }));

  return (
    <Container size="sm" py="lg">
      <Stack>
        <BackLink href="/rahmeneinsaetze" label="Rahmeneinsätze" />
        <Title order={2}>Nutzerverwaltung</Title>
        <UserAdminPanel
          accounts={accounts}
          onCreate={createAccountAction}
          onSetRole={setRoleAction}
          onResetPassword={resetPasswordAction}
          onSetActive={setAccountActiveAction}
          onUnlock={unlockAccountAction}
          onResetTwoFactor={resetTwoFactorAction}
          onCreateSetupLink={createSetupLinkAction}
          currentUserId={admin.id}
        />
      </Stack>
    </Container>
  );
}
