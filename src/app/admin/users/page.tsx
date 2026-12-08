import { Anchor, Container, Stack, Text, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { requireAdmin } from "@/server/auth/current-user";
import { openSetupLinks } from "@/server/auth/passkey-setup-links";
import { listPasskeysByUser } from "@/server/auth/passkeys";
import { listUsers } from "@/server/auth/users";
import { getDb } from "@/server/db/pg";
import { registrationUnits } from "@/server/helfer/registration";
import {
  convertToHelferAction,
  createAccountAction,
  createSetupLinkAction,
  deleteAccountAction,
  removePasskeyAction,
  resetPasswordAction,
  resetTwoFactorAction,
  revokeSetupLinkAction,
  setAccountActiveAction,
  setEmailAction,
  setRoleAction,
  unlockAccountAction,
} from "./actions";
import { type AccountSummary, UserAdminPanel } from "./UserAdminPanel";

export default async function UsersAdminPage() {
  const admin = await requireAdmin();
  const db = getDb();
  const passkeys = await listPasskeysByUser(db);
  const setupLinks = await openSetupLinks(db);
  const accounts: AccountSummary[] = (await listUsers(db)).map((u) => ({
    id: u.id,
    username: u.username,
    role: u.role,
    deviceKind: u.deviceKind,
    active: u.active,
    lockedUntil: u.lockedUntil?.toISOString() ?? null,
    twoFactor: u.twoFactor,
    passkeys: (passkeys.get(u.id) ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      createdAt: p.createdAt.toISOString(),
      lastUsedAt: p.lastUsedAt?.toISOString() ?? null,
    })),
    setupLinkUntil: setupLinks.get(u.id)?.toISOString() ?? null,
    email: u.email,
  }));

  return (
    <Container size="sm" py="lg">
      <Stack>
        <BackLink href="/admin" label="Datenversorgung" />
        <Title order={2}>Nutzerverwaltung</Title>
        <Text size="sm">
          Hier stehen Admin, Führung und Funktionskonten. Persönliche Konten von
          Helfern pflegst du unter <Anchor href="/admin/helfer">Helfer</Anchor>.
        </Text>
        <UserAdminPanel
          accounts={accounts}
          onCreate={createAccountAction}
          onSetRole={setRoleAction}
          onResetPassword={resetPasswordAction}
          onSetActive={setAccountActiveAction}
          onDelete={deleteAccountAction}
          onUnlock={unlockAccountAction}
          onResetTwoFactor={resetTwoFactorAction}
          onRemovePasskey={removePasskeyAction}
          onCreateSetupLink={createSetupLinkAction}
          onRevokeSetupLink={revokeSetupLinkAction}
          onSetEmail={setEmailAction}
          currentUserId={admin.id}
          convert={{
            units: await registrationUnits(db),
            onConvert: convertToHelferAction,
          }}
        />
      </Stack>
    </Container>
  );
}
