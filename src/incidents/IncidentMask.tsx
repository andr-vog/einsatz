"use client";

import { Box, Button, Group, Paper, Stack, Text } from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import { FrameOperationStatusBadge } from "@/frame-operations/FrameOperationStatusBadge";
import type { FrameOperationStatus } from "@/server/frame-operations/frame-operations";
import { StrengthFigures } from "@/strength/StrengthFigures";
import type { Total } from "@/strength/total";
import {
  IncidentDetail,
  type IncidentPanelProps,
  NewIncidentForm,
} from "./IncidentPanel";

export interface IncidentMaskProps extends IncidentPanelProps {
  frameOperationName: string;
  status: FrameOperationStatus;
  /** Die Gesamtstärke über die Stellen. */
  total: Total;
}

/**
 * Die Einsatzmaske links im Raster des Hauptfensters (Spezifikation 18):
 * ohne gewählten Einsatz der Rahmeneinsatz mit „Neuer Einsatz“, mit gewähltem
 * Einsatz dessen Angaben, Fahrzeuge und ETB. „Neuer Einsatz“ öffnet das
 * Formular hier, nicht als Dialog.
 */
export function IncidentMask(props: IncidentMaskProps) {
  const { incidents, selectedId, readOnly } = props;
  const canCreate = (props.canCreate ?? true) && !readOnly;
  const [creating, setCreating] = useState(false);
  const newIncidentAt = props.newIncidentAt ?? null;
  const formOpen = creating || newIncidentAt !== null;
  const closeForm = () => {
    setCreating(false);
    props.onNewIncidentAtDone?.();
  };
  const startNew = () => {
    props.onSelect(null);
    setCreating(true);
  };
  const selected = incidents.find((i) => i.id === selectedId) ?? null;

  if (formOpen) {
    return (
      <Stack
        className="incident-mask"
        gap="sm"
        component="section"
        aria-label="Neuer Einsatz"
      >
        <Text fw={700}>Neuer Einsatz</Text>
        <NewIncidentForm {...props} onDone={closeForm} />
      </Stack>
    );
  }

  if (selected) {
    return (
      <Stack className="incident-mask" gap="sm">
        <Group justify="space-between" gap="xs" wrap="nowrap">
          <Button
            size="compact-sm"
            variant="subtle"
            leftSection={<IconArrowLeft size={16} />}
            onClick={() => props.onSelect(null)}
          >
            Rahmeneinsatz
          </Button>
          {canCreate && (
            <Button size="compact-sm" onClick={startNew}>
              Neuer Einsatz
            </Button>
          )}
        </Group>
        <IncidentDetail
          key={selected.id}
          {...props}
          incident={selected}
          openIncidents={incidents.filter((i) => !i.closed)}
          hideBack
          hideVehicles
        />
      </Stack>
    );
  }

  const open = incidents.filter((i) => !i.closed).length;
  const closed = incidents.length - open;
  const strength =
    props.total.stationCount > 0 ? (
      <StrengthFigures counts={props.total} />
    ) : (
      "noch keine Meldung"
    );
  const facts: [string, ReactNode][] = [
    [
      "Abschnitte",
      props.sections.length > 0
        ? props.sections.map((s) => s.name).join(", ")
        : null,
    ],
    ["Gesamtstärke", strength],
    [
      "Einsätze",
      incidents.length > 0 ? `${open} offen, ${closed} abgeschlossen` : null,
    ],
  ];

  return (
    <Stack className="incident-mask" gap="sm">
      <Paper withBorder p="sm" component="section" aria-label="Rahmeneinsatz">
        <Group gap="xs" wrap="nowrap" align="flex-start" mb="xs">
          <Text fw={700} style={{ flex: 1, minWidth: 0 }}>
            {props.frameOperationName}
          </Text>
          <FrameOperationStatusBadge status={props.status} />
        </Group>
        <Stack gap={2} component="dl" m={0}>
          {facts
            .filter(([, value]) => value)
            .map(([name, value]) => (
              <Group key={name} gap="xs" wrap="nowrap">
                <Text size="sm" c="dimmed" component="dt" w={110}>
                  {name}
                </Text>
                <Text size="sm" component="dd" m={0}>
                  {value}
                </Text>
              </Group>
            ))}
        </Stack>
      </Paper>
      {canCreate && (
        <Box>
          <Button onClick={startNew}>Neuer Einsatz</Button>
        </Box>
      )}
      {!readOnly && props.canCreate === false && (
        <Text c="dimmed" size="sm">
          Einsätze lassen sich erst nach „Dienst eröffnen“ anlegen.
        </Text>
      )}
      <Text c="dimmed" size="sm">
        Einen Einsatz unten in der Einsatzleiste wählen.
      </Text>
    </Stack>
  );
}
