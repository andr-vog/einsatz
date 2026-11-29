"use client";

import { Table, Text } from "@mantine/core";

export interface FrameOperationLogItem {
  id: string;
  occurredAt: string;
  actor: string | null;
  text: string;
}

const berlinDateTime = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "short",
    timeStyle: "medium",
  }).format(new Date(iso));

/** Das technische Einsatzprotokoll, nur lesend. */
export function FrameOperationLogPanel({
  entries,
}: {
  entries: FrameOperationLogItem[];
}) {
  if (entries.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        Noch keine Einträge.
      </Text>
    );
  }
  return (
    <Table.ScrollContainer minWidth={420}>
      <Table>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Zeit</Table.Th>
            <Table.Th>Ereignis</Table.Th>
            <Table.Th>Nutzer</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {entries.map((entry) => (
            <Table.Tr key={entry.id}>
              <Table.Td style={{ whiteSpace: "nowrap" }}>
                {berlinDateTime(entry.occurredAt)}
              </Table.Td>
              <Table.Td>{entry.text}</Table.Td>
              <Table.Td>{entry.actor ?? "–"}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
