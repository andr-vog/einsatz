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
import { type ReactNode, useActionState, useState } from "react";

export interface LoginState {
  error?: string;
}

export type LoginAction = (
  prev: LoginState,
  formData: FormData,
) => Promise<LoginState>;

export function LoginForm({
  action,
  passkeyLogin,
  forgotPassword = false,
  passwordChanged = false,
}: {
  action: LoginAction;
  /** Die Anmeldung per Passkey unter dem Formular, wo der Server sie anbietet. */
  passkeyLogin?: ReactNode;
  /** Ob „Passwort vergessen?“ angeboten wird (Versand eingerichtet). */
  forgotPassword?: boolean;
  /** Nach dem Zurücksetzen per Link: Hinweis, sich neu anzumelden. */
  passwordChanged?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  // Gesteuert, damit der Nutzername nach einer abgelehnten Anmeldung stehen bleibt.
  const [username, setUsername] = useState("");

  return (
    <Paper
      component="form"
      action={formAction}
      withBorder
      shadow="sm"
      p="lg"
      maw={360}
      mx="auto"
      mt="xl"
    >
      <Stack>
        <Title order={2}>Anmelden</Title>
        {passwordChanged && !state.error && (
          <Alert color="green">
            Dein Passwort ist geändert. Bitte melde dich mit dem neuen an.
          </Alert>
        )}
        {state.error && (
          <Alert color="red" role="alert">
            {state.error}
          </Alert>
        )}
        <TextInput
          name="username"
          label="Nutzername"
          autoComplete="username"
          required
          value={username}
          onChange={(event) => setUsername(event.currentTarget.value)}
        />
        <PasswordInput
          name="password"
          label="Passwort"
          autoComplete="current-password"
          required
        />
        {forgotPassword && (
          <Anchor href="/passwort-vergessen" size="sm">
            Passwort vergessen?
          </Anchor>
        )}
        <Button type="submit" loading={pending} fullWidth>
          Anmelden
        </Button>
        {passkeyLogin}
        <Text size="xs" c="dimmed">
          Du bleibst rund 30 Tage angemeldet.
        </Text>
      </Stack>
    </Paper>
  );
}
