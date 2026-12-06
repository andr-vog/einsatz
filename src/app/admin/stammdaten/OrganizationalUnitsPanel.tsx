"use client";

import {
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  Select,
  Stack,
  Table,
  TextInput,
  Title,
} from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import {
  ORGANIZATIONAL_UNIT_KINDS,
  type OrganizationalUnitKind,
} from "@/masterdata/master-data";

export interface OrganizationalUnitItem {
  id: string;
  name: string;
  kind: OrganizationalUnitKind;
  abbreviation: string | null;
  active: boolean;
}

type UnitInput = {
  name: string;
  kind: OrganizationalUnitKind;
  abbreviation: string | null;
};

export interface OrganizationalUnitsPanelProps {
  units: OrganizationalUnitItem[];
  onCreate: (input: UnitInput) => Promise<ActionResult>;
  onUpdate: (id: string, input: UnitInput) => Promise<ActionResult>;
  onSetActive: (id: string, active: boolean) => Promise<ActionResult>;
}

const KIND_OPTIONS = Object.entries(ORGANIZATIONAL_UNIT_KINDS).map(
  ([value, label]) => ({ value, label }),
);

/** Gliederungen anlegen, ändern, deaktivieren und reaktivieren; löschen gibt es nicht. */
export function OrganizationalUnitsPanel({
  units,
  onCreate,
  onUpdate,
  onSetActive,
}: OrganizationalUnitsPanelProps) {
  const [showInactive, setShowInactive] = useState(false);
  // null: geschlossen; "new": anlegen; sonst die Gliederung, die bearbeitet wird.
  const [editing, setEditing] = useState<OrganizationalUnitItem | "new" | null>(
    null,
  );
  const toggle = useActionRunner();
  const shown = units.filter((u) => u.active || showInactive);

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={3}>Gliederungen</Title>
        <Button onClick={() => setEditing("new")}>Gliederung anlegen</Button>
      </Group>
      <Checkbox
        label="Deaktivierte zeigen"
        checked={showInactive}
        onChange={(e) => setShowInactive(e.currentTarget.checked)}
      />
      <ErrorAlert error={toggle.error} onClose={() => toggle.setError(null)} />
      <Table>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>Kürzel</Table.Th>
            <Table.Th>Art</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {shown.map((unit) => (
            <Table.Tr key={unit.id}>
              <Table.Td>{unit.name}</Table.Td>
              <Table.Td>{unit.abbreviation ?? "–"}</Table.Td>
              <Table.Td>
                {ORGANIZATIONAL_UNIT_KINDS[unit.kind]}{" "}
                {!unit.active && (
                  <Badge color="gray" size="xs">
                    deaktiviert
                  </Badge>
                )}
              </Table.Td>
              <Table.Td>
                <Group gap="xs" justify="flex-end" wrap="nowrap">
                  <Button
                    size="xs"
                    variant="subtle"
                    onClick={() => setEditing(unit)}
                  >
                    Bearbeiten
                  </Button>
                  <Button
                    size="xs"
                    variant="subtle"
                    color={unit.active ? "red" : "blue"}
                    disabled={toggle.busy}
                    onClick={() =>
                      toggle.run(() => onSetActive(unit.id, !unit.active))
                    }
                  >
                    {unit.active ? "Deaktivieren" : "Reaktivieren"}
                  </Button>
                </Group>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Modal
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={
          editing === "new" ? "Gliederung anlegen" : "Gliederung bearbeiten"
        }
      >
        {editing !== null && (
          <UnitForm
            initial={editing === "new" ? null : editing}
            submitLabel={editing === "new" ? "Anlegen" : "Speichern"}
            onSubmit={async (input) => {
              const result =
                editing === "new"
                  ? await onCreate(input)
                  : await onUpdate(editing.id, input);
              if (!result.error) setEditing(null);
              return result;
            }}
          />
        )}
      </Modal>
    </Stack>
  );
}

function UnitForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial: UnitInput | null;
  submitLabel: string;
  onSubmit: (input: UnitInput) => Promise<ActionResult>;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [kind, setKind] = useState<OrganizationalUnitKind>(
    initial?.kind ?? "ortsverein",
  );
  const [abbreviation, setAbbreviation] = useState(initial?.abbreviation ?? "");
  const submit = useActionRunner();

  return (
    <Stack>
      <TextInput
        label="Name"
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
        required
      />
      <TextInput
        label="Kürzel"
        description="2 bis 4 Buchstaben, z. B. STM. Daraus entstehen die Nutzernamen der Helfer (STMVicoVogelgesang)."
        value={abbreviation}
        maxLength={4}
        onChange={(e) => setAbbreviation(e.currentTarget.value.toUpperCase())}
      />
      <Select
        label="Art"
        data={KIND_OPTIONS}
        value={kind}
        onChange={(value) => value && setKind(value as OrganizationalUnitKind)}
        allowDeselect={false}
      />
      <ErrorAlert error={submit.error} onClose={() => submit.setError(null)} />
      <Group justify="flex-end">
        <Button
          loading={submit.busy}
          onClick={() =>
            submit.run(() =>
              onSubmit({ name, kind, abbreviation: abbreviation || null }),
            )
          }
        >
          {submitLabel}
        </Button>
      </Group>
    </Stack>
  );
}
