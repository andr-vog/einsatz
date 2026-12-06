"use client";

import {
  Alert,
  Button,
  Paper,
  PasswordInput,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { type FormEvent, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";

export const PASSWORDS_DIFFER = "Die beiden Passwörter sind nicht gleich.";

/**
 * Die Seite hinter einer Einladung: Der Helfer sieht seinen Nutzernamen,
 * setzt ein Passwort und ist danach angemeldet.
 */
export function InvitationForm({
  owner,
  onRedeem,
}: {
  /** Wem die Einladung gilt; null, wenn sie nicht (mehr) gilt. */
  owner: { firstName: string; username: string } | null;
  onRedeem: (password: string) => Promise<ActionResult>;
}) {
  const { busy, error, setError, run } = useActionRunner();
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");

  if (!owner) {
    return (
      <Paper withBorder p="lg" maw={400} mx="auto" mt="xl">
        <Stack>
          <Title order={2}>Einladung</Title>
          <Alert color="red">
            Diese Einladung gilt nicht (mehr). Bitte bei der Führung eine neue
            erfragen.
          </Alert>
        </Stack>
      </Paper>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (password !== repeated) {
      setError(PASSWORDS_DIFFER);
      return;
    }
    await run(() => onRedeem(password));
  };

  return (
    <Paper withBorder p="lg" maw={400} mx="auto" mt="xl">
      <form onSubmit={submit}>
        <Stack>
          <Title order={2}>Willkommen, {owner.firstName}</Title>
          <Text size="sm">
            Du meldest dich künftig als <strong>{owner.username}</strong> an.
            Bitte lege dafür jetzt ein Passwort fest.
          </Text>
          <ErrorAlert error={error} onClose={() => setError(null)} />
          <PasswordInput
            label="Passwort"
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
          <Button type="submit" loading={busy}>
            Passwort setzen und anmelden
          </Button>
        </Stack>
      </form>
    </Paper>
  );
}
