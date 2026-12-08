"use client";

import {
  Alert,
  Anchor,
  Button,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { type FormEvent, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";

/**
 * „Passwort vergessen“: Nutzername oder E-Mail-Adresse eingeben, danach
 * immer dieselbe Antwort, ob es ein Konto gibt oder nicht.
 */
export function ForgotPasswordForm({
  available,
  onRequest,
}: {
  /** Ob der Versand eingerichtet ist; sonst nur der Hinweis auf die Führung. */
  available: boolean;
  onRequest: (input: string) => Promise<ActionResult>;
}) {
  const { busy, error, setError, run } = useActionRunner();
  const [input, setInput] = useState("");
  const [sent, setSent] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const result = await run(() => onRequest(input));
    if (result && !result.error) setSent(true);
  };

  return (
    <Paper withBorder p="lg" maw={400} mx="auto" mt="xl">
      <Stack>
        <Title order={2}>Passwort vergessen</Title>
        {!available ? (
          <Text>
            Passwort zurücksetzen per E-Mail ist hier nicht eingerichtet. Bitte
            wende dich an die Führung.
          </Text>
        ) : sent ? (
          <Alert color="blue">
            Wenn ein passendes Konto eine E-Mail-Adresse hat, kommt in wenigen
            Minuten ein Link. Er gilt 60 Minuten. Schau auch im Spam-Ordner
            nach.
          </Alert>
        ) : (
          <form onSubmit={submit}>
            <Stack>
              <Text size="sm">
                Du bekommst einen Link an die E-Mail-Adresse, die für dein Konto
                hinterlegt ist. Ohne hinterlegte Adresse hilft dir die Führung.
              </Text>
              <ErrorAlert error={error} onClose={() => setError(null)} />
              <TextInput
                label="Nutzername oder E-Mail-Adresse"
                autoComplete="username"
                value={input}
                onChange={(e) => setInput(e.currentTarget.value)}
                required
              />
              <Button type="submit" loading={busy}>
                Link anfordern
              </Button>
            </Stack>
          </form>
        )}
        <Anchor href="/login" size="sm">
          Zurück zur Anmeldung
        </Anchor>
      </Stack>
    </Paper>
  );
}
