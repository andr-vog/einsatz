"use client";

import {
  Alert,
  Button,
  Group,
  Stack,
  Textarea,
  TextInput,
} from "@mantine/core";
import { useActionState, useState } from "react";

export interface FrameOperationFormState {
  error?: string;
}

export type FrameOperationFormAction = (
  prev: FrameOperationFormState,
  formData: FormData,
) => Promise<FrameOperationFormState>;

export function NewFrameOperationForm({
  action,
}: {
  action: FrameOperationFormAction;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  // Gesteuert, damit eine abgelehnte Eingabe nach dem Absenden stehen bleibt.
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  return (
    <form action={formAction}>
      <Stack>
        {state.error && (
          <Alert color="red" role="alert">
            {state.error}
          </Alert>
        )}
        <TextInput
          name="name"
          label="Bezeichnung"
          required
          data-autofocus
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
        />
        <Textarea
          name="description"
          label="Beschreibung"
          value={description}
          onChange={(event) => setDescription(event.currentTarget.value)}
        />
        <Group justify="flex-end">
          <Button type="submit" loading={pending}>
            Rahmeneinsatz eröffnen
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
