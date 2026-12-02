"use client";

import { Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { type FormEvent, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import type { SectionOption } from "./IncidentForm";

interface SectionsProps {
  sections: SectionOption[];
  onCreate: (name: string) => Promise<ActionResult>;
  onRename: (id: string, name: string) => Promise<ActionResult>;
}

/**
 * Die Abschnitte eines Rahmeneinsatzes anlegen und umbenennen. Löschen
 * gibt es nicht: Abschnitte bleiben, auch ohne Einsätze. Jedes Öffnen
 * beginnt frisch, ohne alte Meldung und angefangene Eingaben.
 */
export function SectionsModal({
  opened,
  onClose,
  ...props
}: SectionsProps & { opened: boolean; onClose: () => void }) {
  return (
    <Modal opened={opened} onClose={onClose} title="Abschnitte">
      {/* Der Inhalt existiert nur, solange der Dialog offen ist. */}
      {opened && <Sections {...props} />}
    </Modal>
  );
}

function Sections({ sections, onCreate, onRename }: SectionsProps) {
  const action = useActionRunner();
  const [name, setName] = useState("");

  const create = async (event: FormEvent) => {
    event.preventDefault();
    // Enter im Feld sendet auch, während der Knopf noch lädt.
    if (action.busy || !name.trim()) return;
    const sent = name;
    const result = await action.run(() => onCreate(sent));
    // Ein inzwischen weitergetippter Name bleibt stehen.
    if (result && !result.error) setName((now) => (now === sent ? "" : now));
  };

  return (
    <Stack gap="sm">
      <ErrorAlert error={action.error} onClose={() => action.setError(null)} />
      {sections.length === 0 ? (
        <Text c="dimmed" size="sm">
          Noch kein Abschnitt. Abschnitte gliedern die Einsätze, etwa nach Ort
          oder Strecke; unten einen anlegen.
        </Text>
      ) : (
        sections.map((section) => (
          <SectionRow
            key={section.id}
            section={section}
            busy={action.busy}
            onRename={(newName) =>
              action.run(() => onRename(section.id, newName))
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
  );
}

function SectionRow({
  section,
  busy,
  onRename,
}: {
  section: SectionOption;
  busy: boolean;
  onRename: (name: string) => Promise<ActionResult | null>;
}) {
  // Solange jemand hier tippt, gilt seine Eingabe; sonst folgt das Feld dem
  // Namen, auch nach einer Umbenennung durch einen anderen (Live-Update).
  const [draft, setDraft] = useState<string | null>(null);
  const changed =
    draft !== null && draft.trim() !== "" && draft.trim() !== section.name;
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (!changed || busy) return;
        const result = await onRename(draft);
        if (result && !result.error) setDraft(null);
      }}
      noValidate
    >
      <Group gap="xs" wrap="nowrap">
        <TextInput
          aria-label={`Name von Abschnitt ${section.name}`}
          value={draft ?? section.name}
          onChange={(e) => setDraft(e.currentTarget.value)}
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
