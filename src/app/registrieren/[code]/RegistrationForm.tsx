"use client";

import {
  Alert,
  Anchor,
  Button,
  Paper,
  PasswordInput,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { PASSWORDS_DIFFER } from "@/app/einladung/[token]/InvitationForm";
import { useActionRunner } from "@/app/useActionRunner";

export interface RegistrationInput {
  firstName: string;
  lastName: string;
  organizationalUnitId: string;
  password: string;
}

export type RegistrationFormProps =
  | { mode: "invalid" }
  /** Jemand ist angemeldet, der kein Helfer ist. */
  | { mode: "not-helfer"; username: string }
  /** Ein angemeldeter Helfer meldet sich als anwesend. */
  | {
      mode: "present";
      frameOperation: string;
      displayName: string;
      onPresent: () => Promise<ActionResult>;
    }
  | {
      mode: "register";
      frameOperation: string;
      units: { id: string; name: string; abbreviation: string }[];
      onRegister: (
        input: RegistrationInput,
      ) => Promise<ActionResult & { waiting?: string }>;
    };

/**
 * Die Seite hinter dem Registrierungs-QR (Spezifikation 24): Wer noch kein
 * Konto hat, legt eines an; wer angemeldet ist, meldet sich als anwesend.
 */
export function RegistrationForm(props: RegistrationFormProps) {
  return (
    <Paper withBorder p="lg" maw={420} mx="auto" mt="xl">
      {props.mode === "invalid" ? (
        <Stack>
          <Title order={2}>Registrierung</Title>
          <Alert color="red">
            Dieser Registrierungs-QR gilt nicht (mehr). Bitte bei der Führung
            nachfragen.
          </Alert>
        </Stack>
      ) : props.mode === "not-helfer" ? (
        <Stack>
          <Title order={2}>Registrierung</Title>
          <Text>
            Du bist als „{props.username}“ angemeldet. Registrieren und als
            anwesend melden können sich nur Helfer.
          </Text>
          <Anchor component={Link} href="/">
            Zur Anwendung
          </Anchor>
        </Stack>
      ) : props.mode === "present" ? (
        <Present {...props} />
      ) : (
        <Register {...props} />
      )}
    </Paper>
  );
}

function Present({
  frameOperation,
  displayName,
  onPresent,
}: Extract<RegistrationFormProps, { mode: "present" }>) {
  const { busy, error, setError, run } = useActionRunner();
  const router = useRouter();
  return (
    <Stack>
      <Title order={2}>{frameOperation}</Title>
      <Text>Hallo {displayName}! Bist du vor Ort?</Text>
      <ErrorAlert error={error} onClose={() => setError(null)} />
      <Button
        size="lg"
        loading={busy}
        onClick={async () => {
          const result = await run(onPresent);
          if (result && !result.error) router.push("/h");
        }}
      >
        Ich bin da
      </Button>
    </Stack>
  );
}

function Register({
  frameOperation,
  units,
  onRegister,
}: Extract<RegistrationFormProps, { mode: "register" }>) {
  const { busy, error, setError, run } = useActionRunner();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [unitId, setUnitId] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [waiting, setWaiting] = useState<string | null>(null);

  if (waiting) {
    return (
      <Stack>
        <Title order={2}>Fast geschafft</Title>
        <Text>
          Für diesen Namen gibt es schon einen Eintrag. Die Führung bestätigt
          gleich, dass du es bist. Danach meldest du dich mit dem Nutzernamen{" "}
          <strong>{waiting}</strong> und deinem Passwort an.
        </Text>
        <Anchor component={Link} href="/login">
          Zur Anmeldung
        </Anchor>
      </Stack>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (password !== repeated) {
      setError(PASSWORDS_DIFFER);
      return;
    }
    let pending: string | undefined;
    await run(async () => {
      const result = await onRegister({
        firstName,
        lastName,
        organizationalUnitId: unitId ?? "",
        password,
      });
      pending = result.waiting;
      return result;
    });
    if (pending) setWaiting(pending);
  };

  return (
    <form onSubmit={submit}>
      <Stack>
        <Title order={2}>{frameOperation}</Title>
        <Text size="sm">
          Registriere dich als Helfer. Danach bist du als anwesend gemeldet; die
          Führung teilt dich ein.
        </Text>
        <ErrorAlert error={error} onClose={() => setError(null)} />
        <TextInput
          label="Vorname"
          autoComplete="given-name"
          value={firstName}
          onChange={(e) => setFirstName(e.currentTarget.value)}
          required
        />
        <TextInput
          label="Nachname"
          autoComplete="family-name"
          value={lastName}
          onChange={(e) => setLastName(e.currentTarget.value)}
          required
        />
        <Select
          label="Ortsverein / Gliederung"
          data={units.map((u) => ({
            value: u.id,
            label: `${u.name} (${u.abbreviation})`,
          }))}
          value={unitId}
          onChange={setUnitId}
          required
        />
        <PasswordInput
          label="Passwort"
          description="Mindestens 12 Zeichen."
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
          Registrieren
        </Button>
        <Text size="xs" c="dimmed">
          Schon ein Konto? Dann zuerst{" "}
          <Anchor component={Link} href="/login" size="xs">
            anmelden
          </Anchor>{" "}
          und den QR-Code danach noch einmal scannen.
        </Text>
      </Stack>
    </form>
  );
}
