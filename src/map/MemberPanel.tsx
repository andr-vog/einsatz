"use client";

import { Button, Group, Select, Stack, Text } from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";

export interface MemberItem {
  id: string;
  username: string;
}

export interface MemberPanelProps {
  /** Die diesem Rahmeneinsatz zugewiesenen Nutzer mit der Rolle Mitarbeit. */
  members: MemberItem[];
  /** Alle aktiven Nutzer mit der Rolle Mitarbeit. */
  assignable: MemberItem[];
  onAssign: (userId: string) => Promise<ActionResult>;
  onUnassign: (userId: string) => Promise<ActionResult>;
  /** Abgeschlossener Rahmeneinsatz: nur die Liste, keine Änderungen. */
  readOnly?: boolean;
}

/** Weist Nutzer mit der Rolle Mitarbeit dem Rahmeneinsatz zu oder entzieht sie. */
export function MemberPanel({
  members,
  assignable,
  onAssign,
  onUnassign,
  readOnly = false,
}: MemberPanelProps) {
  const [chosen, setChosen] = useState<string | null>(null);
  const action = useActionRunner();
  const memberIds = new Set(members.map((m) => m.id));
  const options = assignable
    .filter((u) => !memberIds.has(u.id))
    .map((u) => ({ value: u.id, label: u.username }));

  const assign = async () => {
    if (!chosen) return;
    const result = await action.run(() => onAssign(chosen));
    if (result && !result.error) setChosen(null);
  };

  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed">
        {readOnly
          ? "Der Rahmeneinsatz ist abgeschlossen; die Zuweisungen lassen sich nicht mehr ändern."
          : "Zugewiesene Mitarbeit bearbeitet ETB, Stärke und Lagekarte dieses Rahmeneinsatzes."}
      </Text>
      {members.length === 0 ? (
        <Text size="sm">Noch niemand zugewiesen.</Text>
      ) : (
        <Stack gap="xs" data-testid="members">
          {members.map((member) => (
            <Group key={member.id} justify="space-between" wrap="nowrap">
              <Text style={{ overflowWrap: "anywhere" }}>
                {member.username}
              </Text>
              {!readOnly && (
                <Button
                  size="xs"
                  variant="light"
                  color="red"
                  disabled={action.busy}
                  aria-label={`Zuweisung von ${member.username} entziehen`}
                  onClick={() => action.run(() => onUnassign(member.id))}
                >
                  Entziehen
                </Button>
              )}
            </Group>
          ))}
        </Stack>
      )}
      {!readOnly && (
        <Group align="flex-end" gap="xs" wrap="nowrap">
          <Select
            label="Mitarbeit zuweisen"
            placeholder={
              options.length === 0 ? "Niemand mehr verfügbar" : "Nutzer wählen"
            }
            data={options}
            value={chosen}
            onChange={setChosen}
            searchable
            nothingFoundMessage="Kein Nutzer gefunden"
            comboboxProps={{ withinPortal: false }}
            disabled={options.length === 0}
            style={{ flex: 1 }}
          />
          <Button onClick={assign} disabled={!chosen || action.busy}>
            Zuweisen
          </Button>
        </Group>
      )}
      <ErrorAlert error={action.error} onClose={() => action.setError(null)} />
    </Stack>
  );
}
