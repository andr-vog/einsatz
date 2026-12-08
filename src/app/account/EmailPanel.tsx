"use client";

import {
  Alert,
  Button,
  PasswordInput,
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
 * Die eigene E-Mail-Adresse (Spezifikation 26): für „Passwort vergessen“ und
 * Hinweise. Ändern mit dem aktuellen Passwort; leer lassen entfernt sie.
 */
export function EmailPanel({
  email,
  onSave,
}: {
  email: string | null;
  onSave: (email: string, currentPassword: string) => Promise<ActionResult>;
}) {
  const { busy, error, setError, run } = useActionRunner();
  const [value, setValue] = useState(email ?? "");
  const [password, setPassword] = useState("");
  const [saved, setSaved] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    const result = await run(() => onSave(value, password));
    if (result && !result.error) {
      setPassword("");
      setSaved(true);
    }
  };

  return (
    <form onSubmit={submit}>
      <Stack maw={360}>
        <Title order={4}>E-Mail-Adresse</Title>
        <Text size="sm" c="dimmed">
          Damit setzt du ein vergessenes Passwort selbst zurück („Passwort
          vergessen?“ bei der Anmeldung). Ändert sich die Adresse, bekommt die
          bisherige einen Hinweis.
        </Text>
        <ErrorAlert error={error} onClose={() => setError(null)} />
        {saved && (
          <Alert color="green">Die E-Mail-Adresse ist gespeichert.</Alert>
        )}
        <TextInput
          label="E-Mail-Adresse"
          type="email"
          autoComplete="email"
          value={value}
          onChange={(e) => setValue(e.currentTarget.value)}
        />
        <PasswordInput
          label="Aktuelles Passwort"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
          required
        />
        <Button type="submit" loading={busy} w="fit-content">
          Adresse speichern
        </Button>
      </Stack>
    </form>
  );
}
