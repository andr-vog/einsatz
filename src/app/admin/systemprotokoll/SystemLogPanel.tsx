"use client";

import { Table, Text } from "@mantine/core";

export interface SystemLogItem {
  id: string;
  occurredAt: string;
  actor: string | null;
  text: string;
  ip: string | null;
}

const berlinDateTime = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "short",
    timeStyle: "medium",
  }).format(new Date(iso));

/** Das Systemprotokoll, nur lesend; die IP-Adressen sind gekürzt gespeichert. */
export function SystemLogPanel({ entries }: { entries: SystemLogItem[] }) {
  if (entries.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        Noch keine Einträge.
      </Text>
    );
  }
  return (
    <Table.ScrollContainer minWidth={560}>
      <Table>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Zeit</Table.Th>
            <Table.Th>Ereignis</Table.Th>
            <Table.Th>Nutzer</Table.Th>
            <Table.Th>IP-Netz</Table.Th>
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
              <Table.Td>{entry.ip ?? "–"}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
