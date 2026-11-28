"use client";

import { Button, NativeSelect, Stack, Table, Text } from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import type { SystemLogCategory } from "@/server/systemlog/system-log";

export interface SystemLogItem {
  id: string;
  occurredAt: string;
  actor: string | null;
  text: string;
  ip: string | null;
}

export interface SystemLogPanelPage {
  entries: SystemLogItem[];
  hasMore: boolean;
}

export interface SystemLogPanelProps {
  /** Die jüngsten Einträge aller Arten. */
  initialPage: SystemLogPanelPage;
  onLoad: (
    category: SystemLogCategory,
    beforeId: string | null,
  ) => Promise<ActionResult & { page?: SystemLogPanelPage }>;
}

const CATEGORIES: { value: SystemLogCategory; label: string }[] = [
  { value: "alle", label: "Alle" },
  { value: "anmeldungen", label: "Anmeldungen" },
  { value: "nutzerkonten", label: "Nutzerkonten" },
  { value: "stammdaten", label: "Stammdaten" },
];

const berlinDateTime = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "short",
    timeStyle: "medium",
  }).format(new Date(iso));

/**
 * Das Systemprotokoll, nur lesend, jüngste Einträge zuerst; nach Art
 * filterbar, ältere Einträge auf Wunsch. IP-Adressen sind gekürzt gespeichert.
 */
export function SystemLogPanel({ initialPage, onLoad }: SystemLogPanelProps) {
  const [category, setCategory] = useState<SystemLogCategory>("alle");
  const [page, setPage] = useState(initialPage);
  const loading = useActionRunner();

  // Der Filter wechselt erst mit seinen Einträgen; schlägt das Laden fehl,
  // bleiben Filter und Liste, wie sie waren.
  const choose = (next: SystemLogCategory) =>
    loading.run(async () => {
      const result = await onLoad(next, null);
      const loaded = result.page;
      if (loaded) {
        setCategory(next);
        setPage(loaded);
      }
      return result;
    });

  const loadOlder = () =>
    loading.run(async () => {
      const result = await onLoad(category, page.entries.at(-1)?.id ?? null);
      const older = result.page;
      if (older) {
        setPage((current) => ({
          entries: [...current.entries, ...older.entries],
          hasMore: older.hasMore,
        }));
      }
      return result;
    });

  return (
    <Stack>
      <NativeSelect
        label="Art"
        data={CATEGORIES}
        value={category}
        onChange={(e) =>
          void choose(e.currentTarget.value as SystemLogCategory)
        }
        disabled={loading.busy}
        w="fit-content"
      />
      <ErrorAlert
        error={loading.error}
        onClose={() => loading.setError(null)}
      />
      {page.entries.length === 0 ? (
        <Text size="sm" c="dimmed">
          Noch keine Einträge.
        </Text>
      ) : (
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
              {page.entries.map((entry) => (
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
      )}
      {page.hasMore && (
        <Button
          variant="light"
          w="fit-content"
          loading={loading.busy}
          onClick={loadOlder}
        >
          Ältere laden
        </Button>
      )}
    </Stack>
  );
}
