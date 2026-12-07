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
import { type ReactNode, useState } from "react";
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
  /**
   * Offene Einsätze zum Verknüpfen, nur Nummer, Stichwort und Adresse: am
   * UHS-Gerät alle, am Helfergerät nur der seines Fahrzeugs.
   */
  incidents: { id: string; label: string; address?: string | null }[];
  /** Helfergerät: der Funkrufname des Fahrzeugs, dem der Helfer zugeteilt ist. */
  vehicleCallSign?: string | null;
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
  /**
   * UHS-Gerät: die Belegungstafel (Spezifikation 22) statt der Liste offener
   * Protokolle, mit den Nummern der Protokolle darauf.
   */
  board?: { node: ReactNode; numbers: number[] };
}

/**
 * Die Startseite eines UHS- oder Helfergeräts: neues Protokoll je
 * Protokollart (auch als Nacherfassung eines Papierprotokolls, Entscheidung
 * 10), die eigenen Protokolle, offene zuerst, und an der UHS der QR-Code für
 * Helfer. Ein Helfergerät zeigt statt der Protokollarten groß „Patient zu
 * Einsatz erfassen“ für den Einsatz seines Fahrzeugs und klein „Patient ohne
 * Einsatz erfassen“ (Andreas, 06.12.2026); die Protokollart wählt es danach.
 */
export function DeviceHome(props: DeviceHomeProps) {
  const router = useRouter();
  const [lateEntry, setLateEntry] = useState(false);
  const [incidentId, setIncidentId] = useState("");
  const [busy, setBusy] = useState<ProtocolKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Helfergerät: für welchen Einsatz (oder ohne, "") die Protokollart gewählt wird.
  const [choosingFor, setChoosingFor] = useState<string | null>(null);
  const [helperCode, setHelperCode] = useState<{
    url: string;
    until: string;
  } | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const create = async (kind: ProtocolKind, forIncident = incidentId) => {
    setBusy(kind);
    setError(null);
    try {
      const result = await props.onCreate(kind, forIncident || null, lateEntry);
      if (result.error || !result.number) {
        setError(result.error ?? "Das hat nicht geklappt.");
        setChoosingFor(null);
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
  const kinds = props.kinds ?? PROTOCOL_KINDS;
  const helper = props.kind === "helfer";
  const vehicle = props.vehicleCallSign ?? null;
  const alarm = helper && vehicle ? (props.incidents[0] ?? null) : null;

  return (
    <Stack gap="lg">
      <ErrorAlert error={error} onClose={() => setError(null)} />
      {helper && (
        <Paper withBorder p="md">
          <Stack gap="sm">
            {vehicle ? (
              <>
                <Title order={2} size="h4">
                  {vehicle}
                </Title>
                {alarm ? (
                  <Text>
                    Alarmiert zu <b>{alarm.label}</b>
                    {alarm.address ? ` · ${alarm.address}` : ""}
                  </Text>
                ) : (
                  <Text c="dimmed">
                    {vehicle} ist gerade keinem Einsatz zugewiesen. Wird es
                    alarmiert, erscheint der Einsatz hier.
                  </Text>
                )}
                <Button
                  size="xl"
                  h={96}
                  fullWidth
                  disabled={!alarm || busy !== null}
                  onClick={() => alarm && setChoosingFor(alarm.id)}
                >
                  Patient zu Einsatz erfassen
                </Button>
              </>
            ) : (
              <Button
                size="xl"
                h={96}
                fullWidth
                disabled={busy !== null}
                onClick={() => setChoosingFor("")}
              >
                Patient erfassen
              </Button>
            )}
          </Stack>
        </Paper>
      )}
      {!helper && (
        <Stack gap="sm">
          <Title order={2} size="h4">
            Neues Protokoll
          </Title>
          <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
            {kinds.map((kind) => (
              <Button
                key={kind}
                size="lg"
                h={72}
                variant="light"
                loading={busy === kind}
                disabled={busy !== null}
                onClick={() => create(kind)}
                styles={{
                  label: {
                    whiteSpace: "normal",
                    textAlign: "center",
                    hyphens: "auto",
                    overflowWrap: "anywhere",
                  },
                }}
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
      )}

      {props.board ? (
        <>
          {props.board.node}
          {open.some((r) => !props.board?.numbers.includes(r.number)) && (
            <RecordList
              title="Übergeben, noch offen"
              records={open.filter(
                (r) => !props.board?.numbers.includes(r.number),
              )}
            />
          )}
        </>
      ) : (
        <RecordList
          title="Offen"
          records={open}
          empty="Keine offenen Protokolle."
        />
      )}
      {closed.length > 0 && (
        <RecordList title="Abgeschlossen oder übergeben" records={closed} />
      )}

      {helper && vehicle && (
        <Button
          variant="subtle"
          size="compact-sm"
          style={{ alignSelf: "flex-start" }}
          disabled={busy !== null}
          onClick={() => setChoosingFor("")}
        >
          Patient ohne Einsatz erfassen
        </Button>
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
        opened={choosingFor !== null}
        onClose={() => setChoosingFor(null)}
        title={
          choosingFor
            ? `Patient zu ${props.incidents.find((i) => i.id === choosingFor)?.label ?? "Einsatz"}`
            : "Patient ohne Einsatz"
        }
      >
        <Stack gap="sm">
          <Text size="sm">Welches Protokoll?</Text>
          <SimpleGrid cols={2} spacing="sm">
            {kinds.map((kind) => (
              <Button
                key={kind}
                size="lg"
                h={72}
                variant="light"
                loading={busy === kind}
                disabled={busy !== null}
                onClick={() => create(kind, choosingFor ?? "")}
                styles={{
                  label: {
                    whiteSpace: "normal",
                    textAlign: "center",
                    hyphens: "auto",
                    overflowWrap: "anywhere",
                  },
                }}
              >
                {PROTOCOL_KIND_LABELS[kind]}
              </Button>
            ))}
          </SimpleGrid>
          <Switch
            label="Papierprotokoll nacherfassen"
            checked={lateEntry}
            onChange={(e) => setLateEntry(e.currentTarget.checked)}
          />
        </Stack>
      </Modal>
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
