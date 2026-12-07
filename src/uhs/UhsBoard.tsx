"use client";

import {
  Badge,
  Box,
  Button,
  Group,
  Menu,
  Modal,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type DragEvent, useEffect, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { recordLabel } from "@/patient-records/closures";
import { timeOfDay } from "@/patient-records/record-format";
import {
  UhsSectionsEditor,
  type UhsSectionsEditorProps,
} from "./UhsSectionsEditor";
import {
  formatStay,
  isFull,
  occupancyLabel,
  type UhsSectionColor,
} from "./uhs-section";

/** Ein Bereich auf der Tafel. */
export interface BoardSection {
  id: string;
  name: string;
  places: number | null;
  color: UhsSectionColor | null;
}

/** Ein Patient auf der Tafel: nur Nummer, Art und Zeiten (Entscheidung 4). */
export interface BoardItem {
  id: string;
  number: number;
  kindLabel: string;
  inUhsSince: string;
  inSectionSince: string | null;
  sectionId: string | null;
}

/**
 * Ein angekündigter Patient, noch nicht in der UHS: ein Protokoll, das ein
 * Helfer ankündigt („P 20“), oder ein Einsatz, den die Einsatzleitung an die
 * UHS übergab („E 3“).
 */
export interface AnnouncedItem {
  id: string;
  /** „P 20“ bzw. „E 3“. */
  label: string;
  /** Protokollart bzw. Stichwort des Einsatzes. */
  detail: string;
  /** Wer meldet: Fahrzeuge, „Helfer 3“ oder „Einsatzleitung“. */
  source: string;
  announcedAt: string;
  expectedAt: string | null;
  /** Ein übergebener Einsatz, den die UHS als erledigt markiert. */
  incident: boolean;
}

export interface UhsBoardProps {
  sections: BoardSection[];
  records: BoardItem[];
  /** Angekündigte Patienten (Spezifikation 22, Etappe 3). */
  announced?: AnnouncedItem[];
  /** Wohin ein Klick auf einen Patienten führt: davor, dann die Nummer. */
  hrefBase: string;
  /** Verlegen; ohne nur lesen (Führung, ELW). */
  onPlace?: (
    recordId: string,
    sectionId: string | null,
  ) => Promise<ActionResult>;
  /** Einen übergebenen Einsatz als erledigt markieren; ohne nur lesen. */
  onFinishHandover?: (incidentId: string) => Promise<ActionResult>;
  /**
   * Den Patienten eines übergebenen Einsatzes aufnehmen: neues Protokoll mit
   * dem Einsatz, die Übergabe ist damit erledigt.
   */
  onAdmitHandover?: (
    incidentId: string,
  ) => Promise<ActionResult & { number?: number }>;
  /** Neuer Patient direkt in einem Bereich (Selbstvorsteller). */
  onAdmit?: (sectionId: string) => Promise<ActionResult & { number?: number }>;
  /** „Bereiche verwalten“: ohne nur die Tafel. */
  manage?: Omit<UhsSectionsEditorProps, "sections">;
}

const ENTRANCE = "eingang";

/** Die Uhr der Tafel: jede halbe Minute neu, für die Verweildauer. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * Die Belegungstafel einer UHS (Spezifikation 22): „Eingang“ und je Bereich
 * eine Spalte mit Belegung („3/4“, voll in Rot). Verlegen per Ziehen oder
 * über „Verlegen“ an der Karte, für Touch ohne Ziehen.
 */
export function UhsBoard(props: UhsBoardProps) {
  const now = useNow();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);

  const place = async (recordId: string, sectionId: string | null) => {
    if (!props.onPlace) return;
    setBusy(recordId);
    setError(null);
    try {
      const result = await props.onPlace(recordId, sectionId);
      if (result.error) setError(result.error);
    } finally {
      setBusy(null);
    }
  };

  const admit = async (sectionId: string) => {
    if (!props.onAdmit) return;
    setBusy(sectionId);
    setError(null);
    try {
      const result = await props.onAdmit(sectionId);
      if (result.error) setError(result.error);
      else if (result.number) router.push(`${props.hrefBase}${result.number}`);
    } finally {
      setBusy(null);
    }
  };

  const admitHandover = async (incidentId: string) => {
    if (!props.onAdmitHandover) return;
    setBusy(incidentId);
    setError(null);
    try {
      const result = await props.onAdmitHandover(incidentId);
      if (result.error) setError(result.error);
      else if (result.number) router.push(`${props.hrefBase}${result.number}`);
    } finally {
      setBusy(null);
    }
  };

  const finishHandover = async (incidentId: string) => {
    if (!props.onFinishHandover) return;
    setBusy(incidentId);
    setError(null);
    try {
      const result = await props.onFinishHandover(incidentId);
      if (result.error) setError(result.error);
    } finally {
      setBusy(null);
    }
  };

  const drop = (target: string) => (event: DragEvent) => {
    event.preventDefault();
    setOver(null);
    const recordId = event.dataTransfer.getData("text/x-uhs-record");
    const record = props.records.find((r) => r.id === recordId);
    const sectionId = target === ENTRANCE ? null : target;
    if (record && record.sectionId !== sectionId) place(recordId, sectionId);
  };

  const announced = props.announced ?? [];
  const columns = [
    { id: ENTRANCE, name: "Eingang", places: null, color: null },
    ...props.sections,
  ];

  return (
    <Stack gap="sm">
      <Group justify="space-between">
        <Title order={2} size="h4">
          Belegung
        </Title>
        {props.manage && (
          <Button variant="default" size="xs" onClick={() => setManaging(true)}>
            Bereiche verwalten
          </Button>
        )}
      </Group>
      <ErrorAlert error={error} onClose={() => setError(null)} />
      <SimpleGrid cols={{ base: 1, xs: 2, sm: 3 }}>
        {announced.length > 0 && (
          <Paper
            withBorder
            p="xs"
            data-testid="bereich-Angekündigt"
            style={{ borderStyle: "dashed" }}
          >
            <Stack gap="xs">
              <Group justify="space-between" wrap="nowrap" gap="xs">
                <Text fw={600} size="sm">
                  Angekündigt
                </Text>
                <Badge variant="light" color="blue" style={{ flexShrink: 0 }}>
                  {announced.length}
                </Badge>
              </Group>
              {announced.map((item) => (
                <Paper key={item.id} withBorder p={6}>
                  <Group justify="space-between" align="flex-start" gap={4}>
                    <Box>
                      <Text fw={700}>{item.label}</Text>
                      <Text size="xs" c="dimmed">
                        {item.detail}
                      </Text>
                      <Text size="xs">
                        {`${item.source} · gemeldet ${timeOfDay(item.announcedAt)}`}
                        {item.expectedAt
                          ? ` · Eintreffen ca. ${timeOfDay(item.expectedAt)}`
                          : ""}
                      </Text>
                    </Box>
                    {item.incident &&
                      (props.onAdmitHandover || props.onFinishHandover) && (
                        <Stack gap={4} align="flex-end">
                          {props.onAdmitHandover && (
                            <Button
                              size="compact-sm"
                              loading={busy === item.id}
                              aria-label={`Patient aus ${item.label} aufnehmen`}
                              onClick={() => admitHandover(item.id)}
                            >
                              Aufnehmen
                            </Button>
                          )}
                          {props.onFinishHandover && (
                            <Button
                              size="compact-xs"
                              variant="subtle"
                              color="gray"
                              disabled={busy === item.id}
                              aria-label={`${item.label} erledigt`}
                              onClick={() => finishHandover(item.id)}
                            >
                              Erledigt
                            </Button>
                          )}
                        </Stack>
                      )}
                  </Group>
                </Paper>
              ))}
            </Stack>
          </Paper>
        )}
        {columns.map((column) => {
          const sectionId = column.id === ENTRANCE ? null : column.id;
          const records = props.records.filter(
            (r) => r.sectionId === sectionId,
          );
          const full = isFull(records.length, column.places);
          return (
            <Paper
              key={column.id}
              withBorder
              p="xs"
              data-testid={`bereich-${column.name}`}
              bg={
                over === column.id
                  ? "var(--mantine-color-blue-light)"
                  : undefined
              }
              style={{
                borderTop: column.color
                  ? `4px solid var(--mantine-color-${column.color}-6)`
                  : undefined,
              }}
              onDragOver={
                props.onPlace
                  ? (event) => {
                      event.preventDefault();
                      setOver(column.id);
                    }
                  : undefined
              }
              onDragLeave={() => setOver(null)}
              onDrop={props.onPlace ? drop(column.id) : undefined}
            >
              <Stack gap="xs">
                <Group justify="space-between" wrap="nowrap" gap="xs">
                  <Text fw={600} size="sm">
                    {column.name}
                  </Text>
                  <Badge
                    variant={full ? "filled" : "light"}
                    color={full ? "red" : "gray"}
                    style={{ flexShrink: 0, overflow: "visible" }}
                    aria-label={`belegt ${occupancyLabel(records.length, column.places)}`}
                  >
                    {occupancyLabel(records.length, column.places)}
                  </Badge>
                </Group>
                {records.map((record) => (
                  <Paper
                    key={record.id}
                    withBorder
                    p={6}
                    draggable={Boolean(props.onPlace)}
                    onDragStart={(event) =>
                      event.dataTransfer.setData("text/x-uhs-record", record.id)
                    }
                    style={{ opacity: busy === record.id ? 0.5 : 1 }}
                  >
                    <Group justify="space-between" align="flex-start" gap={4}>
                      <UnstyledButton
                        component={Link}
                        href={`${props.hrefBase}${record.number}`}
                      >
                        <Text fw={700}>{recordLabel(record.number)}</Text>
                        <Text size="xs" c="dimmed">
                          {record.kindLabel}
                        </Text>
                        <Text size="xs">
                          {formatStay(now - Date.parse(record.inUhsSince))} in
                          der UHS
                          {record.inSectionSince
                            ? ` · ${formatStay(now - Date.parse(record.inSectionSince))} hier`
                            : ""}
                        </Text>
                      </UnstyledButton>
                      {props.onPlace && (
                        <Menu position="bottom-end" withinPortal>
                          <Menu.Target>
                            <Button
                              size="compact-xs"
                              variant="default"
                              loading={busy === record.id}
                            >
                              Verlegen
                            </Button>
                          </Menu.Target>
                          <Menu.Dropdown>
                            {columns
                              .filter((c) => c.id !== column.id)
                              .map((target) => (
                                <Menu.Item
                                  key={target.id}
                                  onClick={() =>
                                    place(
                                      record.id,
                                      target.id === ENTRANCE ? null : target.id,
                                    )
                                  }
                                >
                                  {target.id === ENTRANCE
                                    ? "zurück in den Eingang"
                                    : target.name}
                                </Menu.Item>
                              ))}
                          </Menu.Dropdown>
                        </Menu>
                      )}
                    </Group>
                  </Paper>
                ))}
                {records.length === 0 && (
                  <Box>
                    <Text size="xs" c="dimmed">
                      leer
                    </Text>
                  </Box>
                )}
                {props.onAdmit && sectionId !== null && (
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    loading={busy === sectionId}
                    onClick={() => admit(sectionId)}
                  >
                    + Patient hier aufnehmen
                  </Button>
                )}
              </Stack>
            </Paper>
          );
        })}
      </SimpleGrid>
      {props.manage && (
        <Modal
          opened={managing}
          onClose={() => setManaging(false)}
          title="Bereiche verwalten"
          size="xl"
        >
          <UhsSectionsEditor sections={props.sections} {...props.manage} />
        </Modal>
      )}
    </Stack>
  );
}
