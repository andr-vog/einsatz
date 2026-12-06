"use client";

import {
  Alert,
  Button,
  Checkbox,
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
  prepare = false,
}: {
  action: FrameOperationFormAction;
  /** „Dienst vorbereiten“: mit geplantem Beginn, ohne ETB bis zur Eröffnung. */
  prepare?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  // Gesteuert, damit eine abgelehnte Eingabe nach dem Absenden stehen bleibt.
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [plannedStart, setPlannedStart] = useState("");
  const [exercise, setExercise] = useState(false);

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
        {prepare && (
          <TextInput
            name="plannedStart"
            label="Geplanter Beginn"
            type="datetime-local"
            value={plannedStart}
            onChange={(event) => setPlannedStart(event.currentTarget.value)}
          />
        )}
        <Checkbox
          name="exercise"
          label="Übung/Test"
          description="Eigene Nummer (T-…), deutlich gekennzeichnet; ein Admin kann sie später vollständig löschen."
          checked={exercise}
          onChange={(event) => setExercise(event.currentTarget.checked)}
        />
        <Group justify="flex-end">
          <Button type="submit" loading={pending}>
            {prepare ? "Dienst vorbereiten" : "Rahmeneinsatz eröffnen"}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
