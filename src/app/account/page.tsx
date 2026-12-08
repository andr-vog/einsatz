import { Anchor, Container, Divider, Group, Stack, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { findEmail } from "@/server/auth/account-email";
import { requireAccountHolder } from "@/server/auth/current-user";
import { listPasskeys } from "@/server/auth/passkeys";
import { totpStatus } from "@/server/auth/totp";
import { twoFactorRequired } from "@/server/auth/two-factor";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import { getDb } from "@/server/db/pg";
import { hasDevicePin } from "@/server/patient-records/patient-devices";
import {
  addPasskeyAction,
  changeEmailAction,
  changePasswordAction,
  confirmTotpSetupAction,
  deletePasskeyAction,
  disableTotpAction,
  logoutAction,
  logoutOtherSessionsAction,
  passkeyRegistrationOptionsAction,
  regenerateRecoveryCodesAction,
  setDevicePinAction,
  startTotpSetupAction,
} from "./actions";
import { ChangePasswordForm } from "./ChangePasswordForm";
import { DevicePinPanel } from "./DevicePinPanel";
import { EmailPanel } from "./EmailPanel";
import { LogoutButton } from "./LogoutButton";
import { LogoutOtherSessions } from "./LogoutOtherSessions";
import { PasskeyPanel } from "./PasskeyPanel";
import { TwoFactorPanel } from "./TwoFactorPanel";

export default async function AccountPage() {
  const user = await requireAccountHolder();
  const db = getDb();
  const totp = await totpStatus(db, user.id);
  const required = twoFactorRequired(user.role);
  const passkeys = await listPasskeys(db, user.id);
  return (
    <Container size="sm" py="lg">
      <Stack>
        <Group justify="space-between">
          {user.role === "helfer" ? (
            <BackLink href="/h" label="Mein Dienst" />
          ) : (
            <BackLink href="/uebersicht" label="Lageführung" />
          )}
          <LogoutButton action={logoutAction} />
        </Group>
        <Title order={2}>Konto: {user.username}</Title>
        {(user.role === "admin" || user.role === "fuehrung") && (
          <Anchor href="/h">
            Mein Dienst: deine Einteilung und Benachrichtigungen aufs Handy
          </Anchor>
        )}
        <ChangePasswordForm action={changePasswordAction} />
        <Divider />
        <EmailPanel
          email={await findEmail(db, user.id)}
          onSave={changeEmailAction}
        />
        <Divider />
        <TwoFactorPanel
          enabled={totp.enabled}
          enabledAt={totp.enabledAt?.toISOString() ?? null}
          recoveryCodesLeft={totp.recoveryCodesLeft}
          required={required}
          onStart={startTotpSetupAction}
          setupAction={confirmTotpSetupAction}
          regenerateAction={regenerateRecoveryCodesAction}
          disableAction={disableTotpAction}
        />
        <Divider />
        <PasskeyPanel
          passkeys={passkeys.map((passkey) => ({
            id: passkey.id,
            name: passkey.name,
            createdAt: passkey.createdAt.toISOString(),
            lastUsedAt: passkey.lastUsedAt?.toISOString() ?? null,
          }))}
          available={webauthnConfig() !== null}
          onStart={passkeyRegistrationOptionsAction}
          onAdd={addPasskeyAction}
          onDelete={deletePasskeyAction}
        />
        <Divider />
        <DevicePinPanel
          set={await hasDevicePin(db, user.id)}
          onSave={setDevicePinAction}
        />
        <Divider />
        <LogoutOtherSessions action={logoutOtherSessionsAction} />
      </Stack>
    </Container>
  );
}
