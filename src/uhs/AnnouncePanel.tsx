"use client";

import {
  Button,
  Chip,
  Group,
  NativeSelect,
  Paper,
  Stack,
  Text,
} from "@mantine/core";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { timeOfDay } from "@/patient-records/record-format";

/** Wie lange es ca. bis zur UHS dauert: Auswahl in Minuten. */
export const ARRIVAL_CHOICES = [5, 10, 15, 20, 30];

export interface AnnouncePanelProps {
  recordId: string;
  /** Die UHS des Rahmeneinsatzes. */
  stations: { id: string; name: string }[];
  /** Die geltende Ankündigung; null ohne. */
  current: { stationId: string; expectedAt: string | null } | null;
  onAnnounce: (
    recordId: string,
    stationId: string,
    minutes: number | null,
  ) => Promise<ActionResult>;
  onWithdraw: (recordId: string) => Promise<ActionResult>;
}

/**
 * „An UHS ankündigen“ am Helfergerät (Spezifikation 22, Etappe 3): Die UHS
 * sieht dann Patientennummer, Fahrzeug und Eintreffen ca., keine Befunde.
 */
export function AnnouncePanel(props: AnnouncePanelProps) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [stationId, setStationId] = useState(
    props.current?.stationId ?? props.stations[0]?.id ?? "",
  );
  const [minutes, setMinutes] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (props.stations.length === 0) return null;

  const run = async (action: () => Promise<ActionResult>) => {
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      if (result.error) setError(result.error);
      else {
        setEditing(false);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const current = props.current;
  const name = (id: string) =>
    props.stations.find((s) => s.id === id)?.name ?? "UHS";

  return (
    <Paper withBorder p="sm">
      <Stack gap="xs">
        <ErrorAlert error={error} onClose={() => setError(null)} />
        {current && !editing ? (
          <Group justify="space-between" gap="xs">
            <Text fw={600}>
              {`Angekündigt bei ${name(current.stationId)}`}
              {current.expectedAt
                ? ` · Eintreffen ca. ${timeOfDay(current.expectedAt)}`
                : ""}
            </Text>
            <Group gap="xs">
              <Button
                variant="default"
                size="xs"
                onClick={() => setEditing(true)}
              >
                Ändern
              </Button>
              <Button
                variant="subtle"
                color="red"
                size="xs"
                loading={busy}
                onClick={() => run(() => props.onWithdraw(props.recordId))}
              >
                Zurückziehen
              </Button>
            </Group>
          </Group>
        ) : !editing ? (
          <Button variant="default" onClick={() => setEditing(true)}>
            An UHS ankündigen
          </Button>
        ) : (
          <>
            <Text fw={600}>An UHS ankündigen</Text>
            {props.stations.length > 1 && (
              <NativeSelect
                label="UHS"
                value={stationId}
                data={props.stations.map((s) => ({
                  value: s.id,
                  label: s.name,
                }))}
                onChange={(e) => setStationId(e.currentTarget.value)}
              />
            )}
            <Text size="sm">Eintreffen in ca.</Text>
            <Chip.Group
              value={minutes}
              onChange={(value) => setMinutes(value as string | null)}
            >
              <Group gap="xs">
                {ARRIVAL_CHOICES.map((m) => (
                  <Chip key={m} value={String(m)} size="md">
                    {`${m} min`}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
            <Group gap="xs" justify="flex-end">
              <Button variant="default" onClick={() => setEditing(false)}>
                Abbrechen
              </Button>
              <Button
                loading={busy}
                onClick={() =>
                  run(() =>
                    props.onAnnounce(
                      props.recordId,
                      stationId,
                      minutes === null ? null : Number(minutes),
                    ),
                  )
                }
              >
                {`Bei ${name(stationId)} ankündigen`}
              </Button>
            </Group>
          </>
        )}
      </Stack>
    </Paper>
  );
}
