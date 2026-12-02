"use client";

import { Button, Group, Select, Stack, TextInput } from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { runAction } from "./run-action";
import { STATION_KINDS, type StationKind } from "./strength";

/** Name einer Stelle, zum Anlegen (mit `withKind` samt Art) oder Umbenennen. */
export function NameForm({
  label,
  initial,
  submitLabel,
  withKind = false,
  onSubmit,
  onSaved,
  onCancel,
}: {
  label: string;
  initial: string;
  submitLabel: string;
  withKind?: boolean;
  onSubmit: (name: string, kind: StationKind) => Promise<ActionResult>;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial);
  const [kind, setKind] = useState<StationKind>("stelle");
  const [busy, setBusy] = useState(false);
  // Am Feld statt oben im Bereich: auf dem Smartphone steht das Formular oft weit unten.
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await runAction(() => onSubmit(name, kind), setError, onSaved);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Stack gap="xs">
        <TextInput
          label={label}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          error={error}
          errorProps={{ role: "alert" }}
          autoFocus
        />
        {withKind && (
          <Select
            label="Art"
            data={Object.entries(STATION_KINDS).map(([value, label]) => ({
              value,
              label,
            }))}
            value={kind}
            onChange={(value) => value && setKind(value as StationKind)}
            allowDeselect={false}
            comboboxProps={{ withinPortal: false }}
          />
        )}
        <Group gap="xs">
          <Button type="submit" size="xs" loading={busy}>
            {submitLabel}
          </Button>
          <Button size="xs" variant="subtle" onClick={onCancel}>
            Abbrechen
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
