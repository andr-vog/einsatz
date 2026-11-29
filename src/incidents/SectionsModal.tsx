"use client";

import { Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { type FormEvent, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import type { SectionOption } from "./IncidentForm";

/**
 * Die Abschnitte eines Rahmeneinsatzes anlegen und umbenennen. Löschen
 * gibt es nicht: Abschnitte bleiben, auch ohne Einsätze.
 */
export function SectionsModal({
  opened,
  onClose,
  sections,
  onCreate,
  onRename,
}: {
  opened: boolean;
  onClose: () => void;
  sections: SectionOption[];
  onCreate: (name: string) => Promise<ActionResult>;
  onRename: (id: string, name: string) => Promise<ActionResult>;
}) {
  const action = useActionRunner();
  const [name, setName] = useState("");

  const create = async (event: FormEvent) => {
    event.preventDefault();
    // Enter im Feld sendet auch, während der Knopf noch lädt.
    if (action.busy) return;
    const sent = name;
    const result = await action.run(() => onCreate(sent));
    // Ein inzwischen weitergetippter Name bleibt stehen.
    if (result && !result.error) setName((now) => (now === sent ? "" : now));
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Abschnitte">
      <Stack gap="sm">
        <ErrorAlert
          error={action.error}
          onClose={() => action.setError(null)}
        />
        {sections.length === 0 ? (
          <Text c="dimmed" size="sm">
            Noch kein Abschnitt.
          </Text>
        ) : (
          sections.map((section) => (
            <SectionRow
              key={`${section.id}:${section.name}`}
              section={section}
              busy={action.busy}
              onRename={(newName) =>
                void action.run(() => onRename(section.id, newName))
              }
            />
          ))
        )}
        <form onSubmit={create} noValidate>
          <Group align="flex-end" gap="xs" wrap="nowrap">
            <TextInput
              label="Neuer Abschnitt"
              placeholder="z. B. Nord oder km 10–20"
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
              style={{ flex: 1 }}
            />
            <Button type="submit" disabled={!name.trim()} loading={action.busy}>
              Anlegen
            </Button>
          </Group>
        </form>
      </Stack>
    </Modal>
  );
}

function SectionRow({
  section,
  busy,
  onRename,
}: {
  section: SectionOption;
  busy: boolean;
  onRename: (name: string) => void;
}) {
  const [name, setName] = useState(section.name);
  const changed = name.trim() !== "" && name.trim() !== section.name;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) onRename(name);
      }}
      noValidate
    >
      <Group gap="xs" wrap="nowrap">
        <TextInput
          aria-label={`Name von Abschnitt ${section.name}`}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          style={{ flex: 1 }}
        />
        <Button
          type="submit"
          variant="default"
          disabled={!changed || busy}
          aria-label={`${section.name} speichern`}
        >
          Speichern
        </Button>
      </Group>
    </form>
  );
}
