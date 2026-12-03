"use client";

import {
  Alert,
  Anchor,
  Button,
  Paper,
  PasswordInput,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import Link from "next/link";
import { useActionState } from "react";

export interface StartPasswordState {
  error?: string;
  /** Die Vor-Anmeldung ist vorbei; es geht nur über die Anmeldung weiter. */
  restart?: boolean;
}

export type StartPasswordAction = (
  prev: StartPasswordState,
  formData: FormData,
) => Promise<StartPasswordState>;

/** Bei der ersten Anmeldung: das Start-Passwort durch ein eigenes ersetzen. */
export function StartPasswordForm({
  action,
  minLength,
}: {
  action: StartPasswordAction;
  minLength: number;
}) {
  const [state, formAction, pending] = useActionState(action, {});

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
        <Title order={2}>Eigenes Passwort</Title>
        {state.error && (
          <Alert color="red" role="alert">
            {state.error}
          </Alert>
        )}
        {state.restart ? (
          <Anchor component={Link} href="/login">
            Zur Anmeldung
          </Anchor>
        ) : (
          <>
            <Text size="sm">
              Das Start-Passwort hat ein Admin vergeben. Bitte jetzt ein eigenes
              wählen, mindestens {minLength} Zeichen.
            </Text>
            <PasswordInput
              name="password"
              label="Neues Passwort"
              autoComplete="new-password"
              minLength={minLength}
              autoFocus
              required
            />
            <PasswordInput
              name="repeat"
              label="Neues Passwort wiederholen"
              autoComplete="new-password"
              minLength={minLength}
              required
            />
            <Button type="submit" loading={pending} fullWidth>
              Passwort setzen und weiter
            </Button>
          </>
        )}
      </Stack>
    </Paper>
  );
}
