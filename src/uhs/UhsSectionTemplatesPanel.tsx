"use client";

import {
  ActionIcon,
  Button,
  Group,
  Paper,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { SectionFields } from "./UhsSectionsEditor";
import type { UhsSectionInput } from "./uhs-section";

export interface UhsSectionTemplatesPanelProps {
  sections: UhsSectionInput[];
  onSave: (sections: UhsSectionInput[]) => Promise<ActionResult>;
}

const EMPTY: UhsSectionInput = { name: "", places: null, color: null };

/**
 * Die Standardvorlage der UHS-Bereiche im Admin (Spezifikation 22,
 * Entscheidung 1): Jede neue UHS beginnt mit diesen Bereichen.
 */
export function UhsSectionTemplatesPanel(props: UhsSectionTemplatesPanelProps) {
  const [rows, setRows] = useState<UhsSectionInput[]>(props.sections);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const change = (next: UhsSectionInput[]) => {
    setRows(next);
    setSaved(false);
  };
  const swap = (i: number, j: number) => {
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    change(next);
  };

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Title order={3} size="h4">
          Bereiche einer UHS
        </Title>
        <Text size="sm" c="dimmed">
          Jede neu angelegte UHS beginnt mit diesen Bereichen; vor Ort lassen
          sie sich danach anpassen. Bestehende UHS ändern sich nicht.
        </Text>
        <ErrorAlert error={error} onClose={() => setError(null)} />
        {rows.map((row, i) => (
          <Group
            // biome-ignore lint/suspicious/noArrayIndexKey: Zeilen ohne eigene Kennung
            key={i}
            gap="xs"
            align="flex-end"
            wrap="nowrap"
          >
            <SectionFields
              of={`von Zeile ${i + 1}`}
              value={row}
              onChange={(value) =>
                change(rows.map((r, k) => (k === i ? value : r)))
              }
            />
            <ActionIcon
              variant="default"
              size="lg"
              aria-label={`Zeile ${i + 1} nach oben`}
              disabled={i === 0}
              onClick={() => swap(i, i - 1)}
            >
              ↑
            </ActionIcon>
            <ActionIcon
              variant="default"
              size="lg"
              aria-label={`Zeile ${i + 1} entfernen`}
              color="red"
              onClick={() => change(rows.filter((_, k) => k !== i))}
            >
              ×
            </ActionIcon>
          </Group>
        ))}
        <Group>
          <Button variant="default" onClick={() => change([...rows, EMPTY])}>
            Bereich hinzufügen
          </Button>
          <Button
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const result = await props.onSave(rows);
                if (result.error) setError(result.error);
                else setSaved(true);
              } finally {
                setBusy(false);
              }
            }}
          >
            Vorlage speichern
          </Button>
          {saved && <Text size="sm">Gespeichert.</Text>}
        </Group>
      </Stack>
    </Paper>
  );
}
