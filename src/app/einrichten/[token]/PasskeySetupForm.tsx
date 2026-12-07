"use client";

import {
  Alert,
  Button,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import {
  type PublicKeyCredentialCreationOptionsJSON,
  type RegistrationResponseJSON,
  startRegistration,
} from "@simplewebauthn/browser";
import { type FormEvent, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { passkeyRegistrationError } from "@/app/passkey-device-error";
import { useActionRunner } from "@/app/useActionRunner";

export const DEVICE_REFUSED =
  "Das Gerät hat keinen Passkey angelegt. Abgebrochen? Dann bitte erneut versuchen.";

/**
 * Die Seite hinter einem Einrichtungslink: Einsatzleiter mobil legt hier
 * den Passkey auf dem eigenen Handy an, ein Funktionskonto auf seinem Gerät
 * (Fernseher im ELW); danach ist es angemeldet.
 */
export function PasskeySetupForm({
  username,
  available,
  onStart,
  onComplete,
}: {
  /** Wem der Link gehört; null, wenn er nicht (mehr) gilt. */
  username: string | null;
  available: boolean;
  onStart: () => Promise<
    ActionResult & { options?: PublicKeyCredentialCreationOptionsJSON }
  >;
  onComplete: (
    name: string,
    response: RegistrationResponseJSON,
  ) => Promise<ActionResult>;
}) {
  const { busy, error, setError, run } = useActionRunner();
  const [name, setName] = useState("Diensthandy");

  if (!available || !username) {
    return (
      <Paper withBorder p="lg" maw={400} mx="auto" mt="xl">
        <Stack>
          <Title order={2}>Passkey einrichten</Title>
          <Alert color="red">
            {available
              ? "Dieser Einrichtungslink gilt nicht (mehr). Bitte bei einem Admin einen neuen erfragen."
              : "Passkeys sind auf diesem Server nicht eingerichtet."}
          </Alert>
        </Stack>
      </Paper>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    let options: PublicKeyCredentialCreationOptionsJSON | undefined;
    const started = await run(async () => {
      const result = await onStart();
      options = result.options;
      return result;
    });
    if (!started || started.error || !options) return;
    let response: RegistrationResponseJSON;
    try {
      response = await startRegistration({ optionsJSON: options });
    } catch (error) {
      const message = passkeyRegistrationError(error, DEVICE_REFUSED);
      if (message) setError(message);
      return;
    }
    await run(() => onComplete(name, response));
  };

  return (
    <Paper
      component="form"
      onSubmit={submit}
      withBorder
      p="lg"
      maw={400}
      mx="auto"
      mt="xl"
    >
      <Stack>
        <Title order={2}>Passkey einrichten</Title>
        <Text>
          Für <strong>{username}</strong>. Das Gerät fragt gleich nach
          Fingerabdruck, Gesicht oder Geräte-PIN. Danach meldest du dich nur
          noch so an, ohne Passwort.
        </Text>
        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}
        <TextInput
          label="Bezeichnung des Geräts"
          required
          maxLength={100}
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
        />
        <Button type="submit" loading={busy} fullWidth>
          Passkey anlegen
        </Button>
        <Text size="xs" c="dimmed">
          Der Link gilt einmal und höchstens 4 Stunden.
        </Text>
      </Stack>
    </Paper>
  );
}
