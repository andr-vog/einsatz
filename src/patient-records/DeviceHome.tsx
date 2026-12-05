"use client";

import {
  Badge,
  Box,
  Button,
  Group,
  Modal,
  NativeSelect,
  Paper,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import QRCode from "react-qr-code";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { ErrorAlert } from "@/app/ErrorAlert";
import { CLOSURE_LABELS, recordLabel } from "./closures";
import {
  PROTOCOL_KIND_LABELS,
  PROTOCOL_KINDS,
  type ProtocolKind,
} from "./field-catalog";
import type { RecordListItem } from "./record-data";
import { formatDateTime, timeOfDay } from "./record-format";

export interface DeviceHomeProps {
  kind: "uhs" | "helfer";
  records: RecordListItem[];
  /** Offene Einsätze zum Verknüpfen: nur Nummer und Stichwort. */
  incidents: { id: string; label: string }[];
  /** Die Protokollarten, die angeboten werden. */
  kinds?: readonly ProtocolKind[];
  onCreate: (
    kind: ProtocolKind,
    incidentId: string | null,
    lateEntry: boolean,
  ) => Promise<ActionResult & { number?: number }>;
  /** UHS-Gerät: QR-Code für das Helfergerät eines eingeteilten Helfers. */
  onCreateHelperCode?: () => Promise<
    ActionResult & { code?: string; expiresAt?: string }
  >;
  onSignOut: () => Promise<ActionResult>;
}

/**
 * Die Startseite eines UHS- oder Helfergeräts: neues Protokoll je
 * Protokollart (auch als Nacherfassung eines Papierprotokolls, Entscheidung
 * 10), die eigenen Protokolle, offene zuerst, und an der UHS der QR-Code für
 * Helfer.
 */
export function DeviceHome(props: DeviceHomeProps) {
  const router = useRouter();
  const [lateEntry, setLateEntry] = useState(false);
  const [incidentId, setIncidentId] = useState("");
  const [busy, setBusy] = useState<ProtocolKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [helperCode, setHelperCode] = useState<{
    url: string;
    until: string;
  } | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const create = async (kind: ProtocolKind) => {
    setBusy(kind);
    setError(null);
    try {
      const result = await props.onCreate(kind, incidentId || null, lateEntry);
      if (result.error || !result.number) {
        setError(result.error ?? "Das hat nicht geklappt.");
        return;
      }
      router.push(`/patienten/${result.number}`);
    } finally {
      setBusy(null);
    }
  };

  const showHelperCode = async () => {
    if (!props.onCreateHelperCode) return;
    setError(null);
    const result = await props.onCreateHelperCode();
    if (result.error || !result.code || !result.expiresAt) {
      setError(result.error ?? "Das hat nicht geklappt.");
      return;
    }
    setHelperCode({
      url: `${window.location.origin}/patienten/anmelden/${result.code}`,
      until: timeOfDay(result.expiresAt),
    });
  };

  const open = props.records.filter((r) => r.status === "offen");
  const closed = props.records.filter((r) => r.status !== "offen");

  return (
    <Stack gap="lg">
      <ErrorAlert error={error} onClose={() => setError(null)} />
      <Stack gap="sm">
        <Title order={2} size="h4">
          Neues Protokoll
        </Title>
        <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
          {(props.kinds ?? PROTOCOL_KINDS).map((kind) => (
            <Button
              key={kind}
              size="lg"
              h={72}
              variant="light"
              loading={busy === kind}
              disabled={busy !== null}
              onClick={() => create(kind)}
              styles={{ label: { whiteSpace: "normal", textAlign: "center" } }}
            >
              {PROTOCOL_KIND_LABELS[kind]}
            </Button>
          ))}
        </SimpleGrid>
        <Group gap="md" align="flex-end">
          {props.incidents.length > 0 && (
            <NativeSelect
              label="Einsatz"
              value={incidentId}
              onChange={(e) => setIncidentId(e.currentTarget.value)}
              data={[
                { value: "", label: "ohne Einsatz" },
                ...props.incidents.map((i) => ({
                  value: i.id,
                  label: i.label,
                })),
              ]}
            />
          )}
          <Switch
            label="Papierprotokoll nacherfassen"
            checked={lateEntry}
            onChange={(e) => setLateEntry(e.currentTarget.checked)}
          />
        </Group>
      </Stack>

      <RecordList
        title="Offen"
        records={open}
        empty="Keine offenen Protokolle."
      />
      {closed.length > 0 && (
        <RecordList title="Abgeschlossen oder übergeben" records={closed} />
      )}

      <Group gap="sm">
        {props.onCreateHelperCode && (
          <Button variant="default" onClick={showHelperCode}>
            QR-Code für Helfer
          </Button>
        )}
        <Button
          variant="subtle"
          color="red"
          onClick={() => setSigningOut(true)}
        >
          Gerät abmelden
        </Button>
      </Group>

      <Modal
        opened={helperCode !== null}
        onClose={() => setHelperCode(null)}
        title="QR-Code für ein Helfergerät"
      >
        {helperCode && (
          <Stack gap="xs" align="center">
            <Text size="sm">
              Ein eingeteilter Helfer scannt den Code mit seinem Smartphone und
              schreibt dann eigene Protokolle. Der Code gilt für ein Gerät bis{" "}
              {helperCode.until} Uhr.
            </Text>
            <Box bg="white" p="sm">
              <QRCode value={helperCode.url} size={200} aria-label="QR-Code" />
            </Box>
            <Text size="xs" style={{ wordBreak: "break-all" }} ta="center">
              {helperCode.url}
            </Text>
          </Stack>
        )}
      </Modal>
      <ConfirmationModal
        opened={signingOut}
        title="Gerät abmelden?"
        confirmLabel="Abmelden"
        onClose={() => setSigningOut(false)}
        onConfirm={async () => {
          const result = await props.onSignOut();
          if (!result.error) router.refresh();
          return result;
        }}
      >
        <Text size="sm">Danach braucht dieses Gerät einen neuen QR-Code.</Text>
      </ConfirmationModal>
    </Stack>
  );
}

function RecordList({
  title,
  records,
  empty,
}: {
  title: string;
  records: RecordListItem[];
  empty?: string;
}) {
  return (
    <Stack gap="xs">
      <Title order={2} size="h4">
        {title}
      </Title>
      {records.length === 0 && empty && <Text c="dimmed">{empty}</Text>}
      {records.map((record) => (
        <UnstyledButton
          key={record.number}
          component={Link}
          href={`/patienten/${record.number}`}
        >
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
              {record.lateEntry && <Badge variant="light">nacherfasst</Badge>}
            </Group>
          </Paper>
        </UnstyledButton>
      ))}
    </Stack>
  );
}
