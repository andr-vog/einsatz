"use client";

import {
  Anchor,
  Button,
  Group,
  Paper,
  Stack,
  Table,
  Text,
  TextInput,
} from "@mantine/core";
import Link from "next/link";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { recordLabel } from "./closures";
import { PROTOCOL_KIND_LABELS, type ProtocolKind } from "./field-catalog";
import { formatDate, formatDateTime } from "./record-format";

export interface DisclosureHit {
  frameOperationId: string;
  frameOperationName: string;
  number: number;
  kind: string;
  createdAt: string;
  name: string;
  birthDate: string | null;
}

export interface DisclosureSearchProps {
  onSearch: (query: {
    nachname: string;
    vorname: string;
    geburtsdatum: string;
  }) => Promise<ActionResult & { hits?: DisclosureHit[] }>;
}

/**
 * Die Suche für eine Auskunft: Nachname, optional Vorname und Geburtsdatum;
 * je Treffer das Protokoll zum Ansehen und die Auskunft als PDF.
 */
export function DisclosureSearch({ onSearch }: DisclosureSearchProps) {
  const [nachname, setNachname] = useState("");
  const [vorname, setVorname] = useState("");
  const [geburtsdatum, setGeburtsdatum] = useState("");
  const [hits, setHits] = useState<DisclosureHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Stack>
      <Paper withBorder p="md">
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            try {
              const result = await onSearch({
                nachname,
                vorname,
                geburtsdatum,
              });
              setError(result.error ?? null);
              setHits(result.hits ?? null);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Stack gap="sm">
            <Group grow align="flex-end">
              <TextInput
                label="Nachname"
                required
                autoComplete="off"
                value={nachname}
                onChange={(e) => setNachname(e.currentTarget.value)}
              />
              <TextInput
                label="Vorname"
                autoComplete="off"
                value={vorname}
                onChange={(e) => setVorname(e.currentTarget.value)}
              />
              <TextInput
                label="Geburtsdatum"
                type="date"
                value={geburtsdatum}
                onChange={(e) => setGeburtsdatum(e.currentTarget.value)}
              />
            </Group>
            <ErrorAlert error={error} onClose={() => setError(null)} />
            <Group justify="flex-end">
              <Button type="submit" loading={busy}>
                Suchen
              </Button>
            </Group>
          </Stack>
        </form>
      </Paper>
      {hits?.length === 0 && <Text c="dimmed">Keine Protokolle gefunden.</Text>}
      {hits && hits.length > 0 && (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Rahmeneinsatz</Table.Th>
              <Table.Th>Protokoll</Table.Th>
              <Table.Th>Patient</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {hits.map((hit) => (
              <Table.Tr key={`${hit.frameOperationId}-${hit.number}`}>
                <Table.Td>{hit.frameOperationName}</Table.Td>
                <Table.Td>
                  {recordLabel(hit.number)} ·{" "}
                  {PROTOCOL_KIND_LABELS[hit.kind as ProtocolKind] ?? hit.kind}
                  <Text size="xs" c="dimmed">
                    {formatDateTime(hit.createdAt)}
                  </Text>
                </Table.Td>
                <Table.Td>
                  {hit.name}
                  {hit.birthDate && (
                    <Text size="xs" c="dimmed">
                      geb. {formatDate(hit.birthDate)}
                    </Text>
                  )}
                </Table.Td>
                <Table.Td>
                  <Group gap="sm" wrap="nowrap">
                    <Anchor
                      component={Link}
                      href={`/rahmeneinsaetze/${hit.frameOperationId}/patienten/${hit.number}`}
                      size="sm"
                    >
                      Ansehen
                    </Anchor>
                    <Anchor
                      href={`/patientenauskunft/${hit.frameOperationId}/${hit.number}`}
                      size="sm"
                    >
                      Auskunft (PDF)
                    </Anchor>
                  </Group>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </Stack>
  );
}
