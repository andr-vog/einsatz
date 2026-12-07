"use client";

import {
  Badge,
  Box,
  Button,
  Container,
  Group,
  Paper,
  Stack,
  Table,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useFrameOperationEvents } from "@/map/useFrameOperationEvents";
import { CLOSURE_LABELS, recordLabel } from "./closures";
import {
  FramePatientSettingsPanel,
  type FramePatientSettingsPanelProps,
} from "./FramePatientSettingsPanel";
import type { RecordListItem } from "./record-data";
import { formatDateTime } from "./record-format";

/**
 * Die Ablage nach dem Ende des Rahmeneinsatzes, nur für Admin und Führung:
 * je Protokoll ein PDF/A mit Prüfsumme, alle zusammen als ZIP.
 */
export interface PatientArchiveShelf {
  archives: { number: number; href: string; sha256: string; size: number }[];
  /** Wie viele Protokolle noch kein PDF/A haben. */
  missing: number;
  zipHref: string;
  onCreateMissing: () => Promise<ActionResult>;
}

export interface PatientOverviewProps {
  frameOperationId: string;
  frameOperationName: string;
  records: RecordListItem[];
  /** Ob Inhalte gelesen werden dürfen; sonst nur die Liste. */
  canRead: boolean;
  /** Für Admin und Führung, solange der Rahmeneinsatz läuft: wie Geräte zugreifen. */
  showAccessHint?: boolean;
  ablage: PatientArchiveShelf | null;
  /** Nur Admin und Führung, solange der Rahmeneinsatz läuft. */
  settings?: FramePatientSettingsPanelProps | null;
  /** Die Belegungstafeln der UHS (Spezifikation 22), solange der Rahmeneinsatz läuft. */
  uhsBoards?: ReactNode;
  /** Für Tests: ersetzt die Live-Verbindung. */
  eventsHook?: typeof useFrameOperationEvents;
}

/**
 * Die Patientenprotokolle eines Rahmeneinsatzes für Führung und ELW
 * (Spezifikation 20, Etappe 3): die Liste ohne Inhalte, live; für die
 * Führung dazu, wie Geräte zugreifen. Lesen öffnet ein Protokoll und steht
 * im Lesezugriffs-Protokoll.
 */
export function PatientOverview(props: PatientOverviewProps) {
  const router = useRouter();
  const eventsHook = props.eventsHook ?? useFrameOperationEvents;
  const { connected } = eventsHook(
    `/rahmeneinsaetze/${props.frameOperationId}/events`,
    () => router.refresh(),
  );
  const open = props.records.filter((r) => r.status === "offen");
  return (
    <Container size="md" px="sm" py="md">
      <Stack gap="lg">
        <Group justify="space-between">
          <Box>
            <Title order={1} size="h3">
              Patientenprotokolle
            </Title>
            <Text size="sm" c="dimmed">
              {props.frameOperationName} · {open.length} offen
            </Text>
          </Box>
          <Group gap="xs">
            {!connected && (
              <Badge color="orange" variant="light">
                offline
              </Badge>
            )}
            <Button
              variant="default"
              component={Link}
              href={`/rahmeneinsaetze/${props.frameOperationId}`}
            >
              Zur Lage
            </Button>
          </Group>
        </Group>
        {props.uhsBoards}
        {!props.canRead && (
          <Text size="sm" c="dimmed">
            Inhalte liest die Führung; ein Admin erst nach dem Abschluss des
            Rahmeneinsatzes.
          </Text>
        )}
        <Stack gap="xs">
          {props.records.length === 0 && (
            <Text c="dimmed">Noch keine Patientenprotokolle.</Text>
          )}
          {props.records.map((record) =>
            props.canRead ? (
              <UnstyledButton
                key={record.number}
                component={Link}
                href={`/rahmeneinsaetze/${props.frameOperationId}/patienten/${record.number}`}
              >
                <RecordCard record={record} />
              </UnstyledButton>
            ) : (
              <RecordCard key={record.number} record={record} />
            ),
          )}
        </Stack>
        {props.ablage && <ArchiveShelf {...props.ablage} />}
        {props.showAccessHint && <AccessHint />}
        {props.settings && <FramePatientSettingsPanel {...props.settings} />}
      </Stack>
    </Container>
  );
}

function ArchiveShelf(props: PatientArchiveShelf) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Title order={2} size="h4">
          Ablage (PDF/A)
        </Title>
        <Text size="sm" c="dimmed">
          Je Protokoll ein PDF/A mit Unterschriften zur revisionssicheren Ablage
          außerhalb der Anwendung. Jedes Herunterladen steht im
          Lesezugriffs-Protokoll. Die Anwendung löscht die Protokolle 10 Jahre
          nach dem Ende des Rahmeneinsatzes.
        </Text>
        <ErrorAlert error={error} onClose={() => setError(null)} />
        {props.missing > 0 && (
          <Group justify="space-between">
            <Text size="sm">
              {props.missing === 1
                ? "1 Protokoll hat noch kein PDF/A."
                : `${props.missing} Protokolle haben noch kein PDF/A.`}
            </Text>
            <Button
              size="xs"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const result = await props.onCreateMissing();
                  if (result.error) setError(result.error);
                  else router.refresh();
                } finally {
                  setBusy(false);
                }
              }}
            >
              PDF/A erzeugen
            </Button>
          </Group>
        )}
        {props.archives.length > 0 && (
          <>
            <Group>
              <Button component="a" href={props.zipHref} variant="default">
                Alle als ZIP herunterladen
              </Button>
            </Group>
            <Table fz="sm">
              <Table.Tbody>
                {props.archives.map((a) => (
                  <Table.Tr key={a.number}>
                    <Table.Td>
                      <a href={a.href}>{recordLabel(a.number)}</a>
                    </Table.Td>
                    <Table.Td>{Math.ceil(a.size / 1024)} KB</Table.Td>
                    <Table.Td
                      style={{
                        fontFamily: "monospace",
                        wordBreak: "break-all",
                      }}
                    >
                      SHA-256 {a.sha256}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </>
        )}
      </Stack>
    </Paper>
  );
}

/**
 * Für die Führung: wie Geräte an die Protokolle kommen. QR-Codes für Geräte
 * ohne Konto gibt es nicht mehr (Spezifikation 24).
 */
function AccessHint() {
  return (
    <Stack gap={4}>
      <Title order={2} size="h4">
        Zugänge
      </Title>
      <Text size="sm" c="dimmed">
        Helfer erfassen Patienten mit dem eigenen Konto unter „Mein Dienst“,
        sobald sie unter „Einteilung“ auf ein Fahrzeug, einen Trupp oder in eine
        UHS eingeteilt sind. Ein UHS-Tablet teilt ihr dort einer UHS zu. Mit der
        Einteilung endet der Zugriff.
      </Text>
    </Stack>
  );
}

function RecordCard({ record }: { record: RecordListItem }) {
  return (
    <Paper withBorder p="sm">
      <Group justify="space-between" wrap="nowrap">
        <Box>
          <Text fw={600}>
            {recordLabel(record.number)} · {record.kindLabel}
          </Text>
          <Text size="sm" c="dimmed">
            {formatDateTime(record.createdAt)} · {record.holder}
            {record.closure ? ` · ${CLOSURE_LABELS[record.closure]}` : ""}
          </Text>
        </Box>
        <Group gap="xs">
          {record.lateEntry && <Badge variant="light">nacherfasst</Badge>}
          <Badge
            variant="light"
            color={record.status === "offen" ? "blue" : "gray"}
          >
            {record.status}
          </Badge>
        </Group>
      </Group>
    </Paper>
  );
}
