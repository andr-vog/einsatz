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
import Link from "next/link";
import { useActionState } from "react";

export interface SecondFactorState {
  error?: string;
  /** Die Vor-Anmeldung ist vorbei; es geht nur über die Anmeldung weiter. */
  restart?: boolean;
}

export type SecondFactorAction = (
  prev: SecondFactorState,
  formData: FormData,
) => Promise<SecondFactorState>;

export function SecondFactorForm({ action }: { action: SecondFactorAction }) {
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
        <Title order={2}>Zweiter Faktor</Title>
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
              Den aktuellen Code aus der Authenticator-App eingeben, oder einen
              Wiederherstellungscode.
            </Text>
            <TextInput
              name="code"
              label="Code"
              autoComplete="one-time-code"
              inputMode="text"
              autoFocus
              required
            />
            <Button type="submit" loading={pending} fullWidth>
              Bestätigen
            </Button>
          </>
        )}
      </Stack>
    </Paper>
  );
}
