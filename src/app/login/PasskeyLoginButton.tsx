"use client";

import { Alert, Button, Divider, Stack } from "@mantine/core";
import {
  type AuthenticationResponseJSON,
  browserSupportsWebAuthn,
  type PublicKeyCredentialRequestOptionsJSON,
  startAuthentication,
} from "@simplewebauthn/browser";
import { useEffect, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { useActionRunner } from "@/app/useActionRunner";

export const NO_PASSKEY_CHOSEN =
  "Kein Passkey gewählt. Abgebrochen, oder liegt auf diesem Gerät keiner für diese Seite?";

/**
 * „Mit Passkey anmelden“: Das Gerät bietet seine Passkeys für diese Seite an,
 * ohne Nutzername. Erscheint nur, wo der Browser Passkeys kann.
 */
export function PasskeyLoginButton({
  onOptions,
  onLogin,
}: {
  onOptions: () => Promise<
    ActionResult & { options?: PublicKeyCredentialRequestOptionsJSON }
  >;
  onLogin: (response: AuthenticationResponseJSON) => Promise<ActionResult>;
}) {
  const [supported, setSupported] = useState(false);
  const { busy, error, setError, run } = useActionRunner();

  // Erst im Browser prüfen; der Server weiß nicht, was das Gerät kann.
  useEffect(() => setSupported(browserSupportsWebAuthn()), []);
  if (!supported) return null;

  const logIn = async () => {
    let options: PublicKeyCredentialRequestOptionsJSON | undefined;
    const started = await run(async () => {
      const result = await onOptions();
      options = result.options;
      return result;
    });
    if (!started || !options) return;
    let response: AuthenticationResponseJSON;
    try {
      response = await startAuthentication({ optionsJSON: options });
    } catch {
      setError(NO_PASSKEY_CHOSEN);
      return;
    }
    await run(() => onLogin(response));
  };

  return (
    <Stack gap="xs">
      <Divider label="oder" labelPosition="center" />
      {error && (
        <Alert color="red" role="alert">
          {error}
        </Alert>
      )}
      <Button variant="default" fullWidth loading={busy} onClick={logIn}>
        Mit Passkey anmelden
      </Button>
    </Stack>
  );
}
