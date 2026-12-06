"use client";

import {
  Badge,
  Box,
  Button,
  Container,
  Group,
  Modal,
  NativeSelect,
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
import QRCode from "react-qr-code";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useFrameOperationEvents } from "@/map/useFrameOperationEvents";
import { CLOSURE_LABELS, recordLabel } from "./closures";
import {
  FramePatientSettingsPanel,
  type FramePatientSettingsPanelProps,
} from "./FramePatientSettingsPanel";
import type { RecordListItem } from "./record-data";
import { formatDateTime, timeOfDay } from "./record-format";

type CodeResult = ActionResult & { code?: string; expiresAt?: string };

/** Ein angemeldetes Gerät, wie die Führung es sieht. */
export interface PatientDeviceItem {
  id: string;
  label: string;
  lastUsedAt: string;
}

/** Was nur Admin und Führung sehen: UHS-Codes und Geräte. */
export interface PatientDeviceManagement {
  stations: {
    id: string;
    name: string;
    devices: PatientDeviceItem[];
    onCreateCode: () => Promise<CodeResult>;
    onSignOutAll: () => Promise<ActionResult>;
  }[];
  helpers: PatientDeviceItem[];
  /** Die eingesetzten Fahrzeuge, denen ein Helfer zugeteilt werden kann. */
  vehicles: { id: string; callSign: string }[];
  /** QR-Code für einen Helfer auf diesem Fahrzeug oder (null) ohne Fahrzeug. */
  onCreateHelperCode: (vehicleId: string | null) => Promise<CodeResult>;
  onSignOut: (deviceId: string) => Promise<ActionResult>;
}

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
  devices: PatientDeviceManagement | null;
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
 * Führung dazu die Geräte mit QR-Codes. Lesen öffnet ein Protokoll und steht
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
        {props.devices && <DeviceManagement {...props.devices} />}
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

const NO_VEHICLE = "ohne";

/**
 * UHS-Geräte je UHS und Helfergeräte. Einen Helfer teilt die Führung beim
 * QR-Code fest einem eingesetzten Fahrzeug zu; ist das Fahrzeug alarmiert,
 * erfasst er Patienten zu dessen Einsatz.
 */
function DeviceManagement(props: PatientDeviceManagement) {
  const [code, setCode] = useState<{
    title: string;
    url: string;
    until: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Das Fahrzeug für den nächsten Helfer-Code; NO_VEHICLE für ohne.
  const [helperVehicle, setHelperVehicle] = useState("");
  const [signingOut, setSigningOut] = useState<{
    title: string;
    run: () => Promise<ActionResult>;
  } | null>(null);

  const show = async (title: string, create: () => Promise<CodeResult>) => {
    setError(null);
    const result = await create();
    if (result.error || !result.code || !result.expiresAt) {
      setError(result.error ?? "Das hat nicht geklappt.");
      return;
    }
    setCode({
      title,
      url: `${window.location.origin}/patienten/anmelden/${result.code}`,
      until: timeOfDay(result.expiresAt),
    });
  };

  return (
    <Stack gap="sm">
      <Title order={2} size="h4">
        Geräte
      </Title>
      <Text size="sm" c="dimmed">
        Ein Tablet an der UHS oder das Smartphone eines eingeteilten Helfers
        meldet sich per QR-Code an, ohne eigenes Konto.
      </Text>
      <ErrorAlert error={error} onClose={() => setError(null)} />
      {props.stations.length === 0 && (
        <Text size="sm" c="dimmed">
          Für UHS-Geräte erst eine Stelle der Art UHS anlegen.
        </Text>
      )}
      {props.stations.map((station) => (
        <DeviceGroup
          key={station.id}
          title={station.name}
          devices={station.devices}
          onSignOut={(device) =>
            setSigningOut({
              title: `${device.label} abmelden?`,
              run: () => props.onSignOut(device.id),
            })
          }
        >
          <Button
            size="xs"
            variant="default"
            onClick={() =>
              show(`UHS-Gerät für ${station.name}`, station.onCreateCode)
            }
          >
            QR-Code für ein UHS-Gerät
          </Button>
          {station.devices.length > 0 && (
            <Button
              size="xs"
              variant="subtle"
              color="red"
              onClick={() =>
                setSigningOut({
                  title: `Alle UHS-Geräte von ${station.name} abmelden?`,
                  run: station.onSignOutAll,
                })
              }
            >
              alle abmelden
            </Button>
          )}
        </DeviceGroup>
      ))}
      <DeviceGroup
        title="Helfergeräte"
        devices={props.helpers}
        onSignOut={(device) =>
          setSigningOut({
            title: `${device.label} abmelden?`,
            run: () => props.onSignOut(device.id),
          })
        }
      >
        <NativeSelect
          size="xs"
          aria-label="Fahrzeug des Helfers"
          value={helperVehicle}
          onChange={(e) => setHelperVehicle(e.currentTarget.value)}
          data={[
            { value: "", label: "Fahrzeug wählen …", disabled: true },
            ...props.vehicles.map((v) => ({ value: v.id, label: v.callSign })),
            { value: NO_VEHICLE, label: "ohne Fahrzeug" },
          ]}
        />
        <Button
          size="xs"
          variant="default"
          disabled={!helperVehicle}
          onClick={() => {
            const vehicle = props.vehicles.find((v) => v.id === helperVehicle);
            show(
              vehicle ? `Helfergerät auf ${vehicle.callSign}` : "Helfergerät",
              () => props.onCreateHelperCode(vehicle ? vehicle.id : null),
            );
          }}
        >
          QR-Code für ein Helfergerät
        </Button>
      </DeviceGroup>
      <Modal
        opened={code !== null}
        onClose={() => setCode(null)}
        title={code?.title}
      >
        {code && (
          <Stack gap="xs" align="center">
            <Text size="sm">
              Der Code meldet genau ein Gerät an und gilt bis {code.until} Uhr.
            </Text>
            <Box bg="white" p="sm">
              <QRCode value={code.url} size={200} aria-label="QR-Code" />
            </Box>
            <Text size="xs" style={{ wordBreak: "break-all" }} ta="center">
              {code.url}
            </Text>
          </Stack>
        )}
      </Modal>
      <ConfirmationModal
        opened={signingOut !== null}
        title={signingOut?.title ?? ""}
        confirmLabel="Abmelden"
        onClose={() => setSigningOut(null)}
        onConfirm={async () =>
          signingOut ? signingOut.run() : Promise.resolve({})
        }
      >
        <Text size="sm">Danach braucht das Gerät einen neuen QR-Code.</Text>
      </ConfirmationModal>
    </Stack>
  );
}

function DeviceGroup({
  title,
  devices,
  onSignOut,
  children,
}: {
  title: string;
  devices: PatientDeviceItem[];
  onSignOut: (device: PatientDeviceItem) => void;
  children: ReactNode;
}) {
  return (
    <Paper withBorder p="sm">
      <Stack gap="xs">
        <Group justify="space-between">
          <Text fw={600}>{title}</Text>
          <Group gap="xs">{children}</Group>
        </Group>
        {devices.length > 0 && (
          <Table fz="sm">
            <Table.Tbody>
              {devices.map((device) => (
                <Table.Tr key={device.id}>
                  <Table.Td>{device.label}</Table.Td>
                  <Table.Td c="dimmed">
                    zuletzt {formatDateTime(device.lastUsedAt)}
                  </Table.Td>
                  <Table.Td ta="right">
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      color="red"
                      onClick={() => onSignOut(device)}
                    >
                      abmelden
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Stack>
    </Paper>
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
