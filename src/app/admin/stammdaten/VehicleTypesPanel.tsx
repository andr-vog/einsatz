"use client";

import {
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";

export interface VehicleTypeItem {
  id: string;
  name: string;
  active: boolean;
}

type TypeInput = { name: string };

export interface VehicleTypesPanelProps {
  types: VehicleTypeItem[];
  onCreate: (input: TypeInput) => Promise<ActionResult>;
  onUpdate: (id: string, input: TypeInput) => Promise<ActionResult>;
  onSetActive: (id: string, active: boolean) => Promise<ActionResult>;
}

/**
 * Fahrzeugarten anlegen, umbenennen, deaktivieren und reaktivieren
 * (Spezifikation 19); löschen gibt es nicht.
 */
export function VehicleTypesPanel({
  types,
  onCreate,
  onUpdate,
  onSetActive,
}: VehicleTypesPanelProps) {
  const [showInactive, setShowInactive] = useState(false);
  // null: geschlossen; "new": anlegen; sonst die Art, die umbenannt wird.
  const [editing, setEditing] = useState<VehicleTypeItem | "new" | null>(null);
  const toggle = useActionRunner();
  const shown = types.filter((t) => t.active || showInactive);

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={3}>Fahrzeugarten</Title>
        <Button onClick={() => setEditing("new")}>Fahrzeugart anlegen</Button>
      </Group>
      <Checkbox
        label="Deaktivierte zeigen"
        checked={showInactive}
        onChange={(e) => setShowInactive(e.currentTarget.checked)}
      />
      <ErrorAlert error={toggle.error} onClose={() => toggle.setError(null)} />
      <Table>
        <Table.Tbody>
          {shown.map((type) => (
            <Table.Tr key={type.id}>
              <Table.Td>{type.name}</Table.Td>
              <Table.Td>
                {!type.active && (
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
                    onClick={() => setEditing(type)}
                  >
                    Umbenennen
                  </Button>
                  <Button
                    size="xs"
                    variant="subtle"
                    color={type.active ? "red" : "blue"}
                    disabled={toggle.busy}
                    onClick={() =>
                      toggle.run(() => onSetActive(type.id, !type.active))
                    }
                  >
                    {type.active ? "Deaktivieren" : "Reaktivieren"}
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
          editing === "new" ? "Fahrzeugart anlegen" : "Fahrzeugart umbenennen"
        }
      >
        {editing !== null && (
          <TypeForm
            initial={editing === "new" ? "" : editing.name}
            renaming={editing !== "new"}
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

function TypeForm({
  initial,
  renaming,
  onSubmit,
}: {
  initial: string;
  renaming: boolean;
  onSubmit: (input: TypeInput) => Promise<ActionResult>;
}) {
  const [name, setName] = useState(initial);
  const submit = useActionRunner();

  return (
    <Stack>
      <TextInput
        label="Name"
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
        required
        data-autofocus
      />
      {renaming && (
        <Text size="sm" c="dimmed">
          Fahrzeuge dieser Art tragen danach den neuen Namen.
        </Text>
      )}
      <ErrorAlert error={submit.error} onClose={() => submit.setError(null)} />
      <Group justify="flex-end">
        <Button
          loading={submit.busy}
          onClick={() => submit.run(() => onSubmit({ name }))}
        >
          {renaming ? "Speichern" : "Anlegen"}
        </Button>
      </Group>
    </Stack>
  );
}
