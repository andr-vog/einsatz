"use client";

import { Button, Group, Stack, TextInput } from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { runAction } from "@/strength/run-action";
import { plannedStartInputValue } from "./planned-start";

/** Ändert den geplanten Beginn einer Vorbereitung; leer heißt: keiner. */
export function PlannedStartForm({
  plannedStart,
  onSave,
  onSaved,
}: {
  plannedStart: string | null;
  onSave: (plannedStart: string) => Promise<ActionResult>;
  onSaved: () => void;
}) {
  const [value, setValue] = useState(plannedStartInputValue(plannedStart));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await runAction(() => onSave(value), setError, onSaved);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Stack gap="sm">
        <TextInput
          label="Geplanter Beginn"
          type="datetime-local"
          value={value}
          onChange={(e) => setValue(e.currentTarget.value)}
          error={error}
          errorProps={{ role: "alert" }}
          data-autofocus
        />
        <Group justify="flex-end" gap="xs">
          <Button variant="subtle" onClick={() => setValue("")}>
            Leeren
          </Button>
          <Button type="submit" loading={busy}>
            Speichern
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
