"use client";

import {
  Alert,
  Anchor,
  Button,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import {
  type AuthenticationResponseJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  startAuthentication,
} from "@simplewebauthn/browser";
import { type FormEvent, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { PASSWORDS_DIFFER } from "@/app/einladung/[token]/InvitationForm";
import { passkeyLoginError } from "@/app/passkey-device-error";
import { useActionRunner } from "@/app/useActionRunner";

/** Wem der Link gehört und welchen zweiten Faktor das Konto hat. */
export interface ResetOwner {
  username: string;
  firstName: string | null;
  totp: boolean;
  passkey: boolean;
}

/**
 * Die Seite hinter einem Rücksetzlink: neues Passwort setzen, bei einem
 * Konto mit zweitem Faktor bestätigt mit Code oder Passkey.
 */
export function PasswordResetForm({
  owner,
  onReset,
  onPasskeyOptions,
  onResetWithPasskey,
}: {
  /** null, wenn der Link nicht (mehr) gilt. */
  owner: ResetOwner | null;
  onReset: (password: string, code?: string) => Promise<ActionResult>;
  onPasskeyOptions: () => Promise<
    ActionResult & { options?: PublicKeyCredentialRequestOptionsJSON }
  >;
  onResetWithPasskey: (
    password: string,
    response: AuthenticationResponseJSON,
  ) => Promise<ActionResult>;
}) {
  const { busy, error, setError, run } = useActionRunner();
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [code, setCode] = useState("");

  if (!owner) {
    return (
      <Paper withBorder p="lg" maw={400} mx="auto" mt="xl">
        <Stack>
          <Title order={2}>Passwort zurücksetzen</Title>
          <Alert color="red">
            Dieser Link gilt nicht (mehr). Er gilt 60 Minuten und nur einmal.
          </Alert>
          <Anchor href="/passwort-vergessen">Neuen Link anfordern</Anchor>
        </Stack>
      </Paper>
    );
  }

  const passwordsMatch = () => {
    if (password === repeated) return true;
    setError(PASSWORDS_DIFFER);
    return false;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!passwordsMatch()) return;
    await run(() => onReset(password, owner.totp ? code : undefined));
  };

  const withPasskey = async () => {
    if (!password || !passwordsMatch()) {
      if (!password) setError("Bitte zuerst das neue Passwort eingeben.");
      return;
    }
    let options: PublicKeyCredentialRequestOptionsJSON | undefined;
    const started = await run(async () => {
      const result = await onPasskeyOptions();
      options = result.options;
      return result;
    });
    if (!started || !options) return;
    let response: AuthenticationResponseJSON;
    try {
      response = await startAuthentication({ optionsJSON: options });
    } catch (failure) {
      const message = passkeyLoginError(failure);
      if (message) setError(message);
      return;
    }
    await run(() => onResetWithPasskey(password, response));
  };

  const onlyPasskey = owner.passkey && !owner.totp;

  return (
    <Paper withBorder p="lg" maw={400} mx="auto" mt="xl">
      <form onSubmit={submit}>
        <Stack>
          <Title order={2}>
            {owner.firstName
              ? `Neues Passwort, ${owner.firstName}`
              : "Neues Passwort"}
          </Title>
          <Text size="sm">
            Für dein Konto <strong>{owner.username}</strong>. Danach meldest du
            dich mit dem neuen Passwort an; alle bisherigen Anmeldungen enden.
          </Text>
          <ErrorAlert error={error} onClose={() => setError(null)} />
          <PasswordInput
            label="Neues Passwort"
            description="Mindestens 12 Zeichen, nicht der Nutzername."
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.currentTarget.value)}
            required
          />
          <PasswordInput
            label="Passwort wiederholen"
            autoComplete="new-password"
            value={repeated}
            onChange={(e) => setRepeated(e.currentTarget.value)}
            required
          />
          {owner.totp && (
            <TextInput
              label="Code aus der Authenticator-App"
              description="Oder einer deiner Wiederherstellungscodes."
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.currentTarget.value)}
              required={!owner.passkey}
            />
          )}
          {!onlyPasskey && (
            <Button type="submit" loading={busy}>
              Passwort setzen
            </Button>
          )}
          {owner.passkey && (
            <Button
              variant={onlyPasskey ? "filled" : "default"}
              loading={busy}
              onClick={withPasskey}
            >
              Mit Passkey bestätigen und Passwort setzen
            </Button>
          )}
        </Stack>
      </form>
    </Paper>
  );
}
