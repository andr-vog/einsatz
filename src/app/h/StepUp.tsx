"use client";

import {
  Alert,
  Anchor,
  Button,
  Group,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import {
  type AuthenticationResponseJSON,
  browserSupportsWebAuthn,
  type PublicKeyCredentialRequestOptionsJSON,
  startAuthentication,
} from "@simplewebauthn/browser";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { passkeyLoginError } from "@/app/passkey-device-error";
import { useActionRunner } from "@/app/useActionRunner";

export interface StepUpProps {
  /** Ob das Konto eine Authenticator-App eingerichtet hat. */
  hasTotp: boolean;
  /** Ob der Server Passkeys kann. */
  passkeys: boolean;
  onPasskeyOptions: () => Promise<
    ActionResult & { options?: PublicKeyCredentialRequestOptionsJSON }
  >;
  onPasskey: (response: AuthenticationResponseJSON) => Promise<ActionResult>;
  onTotp: (code: string) => Promise<ActionResult>;
}

/**
 * Schritt nach oben zum zweiten Faktor (Spezifikation 24), ohne neue
 * Anmeldung: mit einem Passkey des Handys oder dem Code der
 * Authenticator-App. Wer keins von beiden hat, legt unter „Konto“ einen
 * Passkey an.
 */
export function StepUp(props: StepUpProps) {
  const router = useRouter();
  const [supported, setSupported] = useState(false);
  const [code, setCode] = useState("");
  const { busy, error, setError, run } = useActionRunner();
  // Erst im Browser prüfen; der Server weiß nicht, was das Gerät kann.
  useEffect(() => setSupported(browserSupportsWebAuthn()), []);

  const withPasskey = async () => {
    let options: PublicKeyCredentialRequestOptionsJSON | undefined;
    const started = await run(async () => {
      const result = await props.onPasskeyOptions();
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
    const result = await run(() => props.onPasskey(response));
    if (result && !result.error) router.refresh();
  };

  const withCode = async (event: FormEvent) => {
    event.preventDefault();
    const result = await run(() => props.onTotp(code));
    if (result && !result.error) router.refresh();
  };

  return (
    <Stack gap="sm">
      {error && (
        <Alert color="red" role="alert">
          {error}
        </Alert>
      )}
      {props.passkeys && supported && (
        <Button size="lg" fullWidth loading={busy} onClick={withPasskey}>
          Mit Passkey bestätigen
        </Button>
      )}
      {props.hasTotp && (
        <form onSubmit={withCode}>
          <Group align="flex-end" gap="xs" wrap="nowrap">
            <TextInput
              label="Code aus der Authenticator-App"
              autoComplete="one-time-code"
              inputMode="numeric"
              value={code}
              onChange={(e) => setCode(e.currentTarget.value)}
              style={{ flex: 1 }}
              required
            />
            <Button type="submit" variant="default" loading={busy}>
              Bestätigen
            </Button>
          </Group>
        </form>
      )}
      {props.passkeys && (
        <Text size="sm" c="dimmed">
          Noch keinen Passkey?{" "}
          <Anchor component={Link} href="/account" inherit>
            Unter „Konto“ einen anlegen
          </Anchor>
          , am besten auf diesem Handy.
        </Text>
      )}
      {!props.passkeys && !props.hasTotp && (
        <Text size="sm">
          Richte unter{" "}
          <Anchor component={Link} href="/account" inherit>
            „Konto“
          </Anchor>{" "}
          eine Authenticator-App ein, dann geht es hier weiter.
        </Text>
      )}
    </Stack>
  );
}
