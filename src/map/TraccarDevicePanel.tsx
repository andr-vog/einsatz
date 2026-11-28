"use client";

import { Button, Select, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import type { TraccarDeviceItem } from "@/app/operations/[id]/traccar-actions";
import { useActionRunner } from "@/app/useActionRunner";
import type { PositionSource } from "@/server/mapsymbols/map-symbols";

export interface TraccarDevicePanelProps {
  deviceId: number | null;
  positionSource: PositionSource;
  reportedAt: Date | null;
  onLoadDevices: () => Promise<
    ActionResult & { devices?: TraccarDeviceItem[] }
  >;
  onAssign: (deviceId: number) => Promise<ActionResult>;
  onUnassign: () => Promise<ActionResult>;
}

const berlinDateTime = (time: Date | string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(time));

const deviceLabel = (device: TraccarDeviceItem) =>
  `${device.name} (ID ${device.id}) · ${
    device.lastUpdate
      ? `letzter Kontakt ${berlinDateTime(device.lastUpdate)}`
      : "noch kein Kontakt"
  }`;

/** Ordnet einem Kartenzeichen ein Traccar-Gerät zu oder löst die Zuordnung. */
export function TraccarDevicePanel({
  deviceId,
  positionSource,
  reportedAt,
  onLoadDevices,
  onAssign,
  onUnassign,
}: TraccarDevicePanelProps) {
  const [devices, setDevices] = useState<TraccarDeviceItem[] | null>(null);
  const loading = useActionRunner();
  const change = useActionRunner();

  // biome-ignore lint/correctness/useExhaustiveDependencies: einmal beim Öffnen laden
  useEffect(() => {
    void loading.run(async () => {
      const result = await onLoadDevices();
      if (result.devices) setDevices(result.devices);
      return result;
    });
  }, []);

  const options = (devices ?? []).map((d) => ({
    value: String(d.id),
    label: deviceLabel(d),
  }));
  if (deviceId !== null && !options.some((o) => o.value === String(deviceId))) {
    options.push({
      value: String(deviceId),
      label: `ID ${deviceId} (in Traccar nicht gefunden)`,
    });
  }

  return (
    <Stack gap="xs">
      <Select
        label="Traccar-Gerät"
        placeholder={loading.busy ? "Geräte werden geladen …" : "Gerät wählen"}
        data={options}
        value={deviceId === null ? null : String(deviceId)}
        onChange={(value) => {
          if (value !== null && Number(value) !== deviceId) {
            void change.run(() => onAssign(Number(value)));
          }
        }}
        disabled={change.busy}
        searchable
        nothingFoundMessage="Kein Gerät gefunden"
        comboboxProps={{ withinPortal: false }}
      />
      <ErrorAlert
        error={loading.error}
        onClose={() => loading.setError(null)}
      />
      {deviceId !== null && (
        <>
          <Text size="sm" c="dimmed">
            {positionSource === "traccar" && reportedAt
              ? `Positionsquelle: Live (Traccar) – zuletzt gemeldet: ${reportedAt.toLocaleString("de-DE")}`
              : "Noch keine Position von Traccar."}
          </Text>
          <Button
            variant="light"
            color="red"
            loading={change.busy}
            onClick={() => change.run(onUnassign)}
          >
            Zuordnung lösen
          </Button>
        </>
      )}
      <ErrorAlert error={change.error} onClose={() => change.setError(null)} />
    </Stack>
  );
}
