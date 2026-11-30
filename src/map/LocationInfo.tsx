"use client";

import { Button, Group, Stack, Text } from "@mantine/core";
import { formatDecimalDegrees, formatDegreesMinutes } from "./coordinates";
import { formatMgrs } from "./mgrs";
import { useClipboardCopy } from "./useClipboardCopy";
import type { LatLng } from "./view";

/**
 * Die Standortanzeige: ein Punkt der Lagekarte in Dezimalgrad, Grad und
 * Dezimalminuten und als MGRS, jede Angabe zum Kopieren. Alles wird im
 * Browser gerechnet; kein Dienst wird gefragt.
 */
export function LocationInfo({ position }: { position: LatLng }) {
  const rows = [
    { label: "Dezimalgrad", value: formatDecimalDegrees(position) },
    { label: "Grad/Minuten", value: formatDegreesMinutes(position) },
    { label: "MGRS", value: formatMgrs(position) },
  ];
  return (
    <Stack gap={6} miw={220}>
      {rows.map((row) => (
        // Ein neuer Punkt beginnt ohne „kopiert“ oder Fehlerhinweis des alten.
        <LocationRow
          key={`${row.label}:${row.value}`}
          label={row.label}
          value={row.value}
        />
      ))}
    </Stack>
  );
}

function LocationRow({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  const { status, copy } = useClipboardCopy();
  return (
    <div>
      <Group justify="space-between" gap="xs" wrap="nowrap">
        <Text size="xs" c="dimmed" fw={600}>
          {label}
        </Text>
        {value !== null && (
          <Button
            size="compact-xs"
            variant="subtle"
            aria-label={`${label} kopieren`}
            onClick={() => copy(value)}
          >
            {status === "copied" ? "kopiert" : "kopieren"}
          </Button>
        )}
      </Group>
      {value === null ? (
        <Text size="sm" c="dimmed">
          nur von 80° S bis 84° N
        </Text>
      ) : (
        <Text size="sm" ff="monospace" style={{ userSelect: "all" }}>
          {value}
        </Text>
      )}
      {status === "failed" && (
        <Text size="xs" c="red" role="alert">
          Kopieren nicht möglich – bitte von Hand markieren.
        </Text>
      )}
    </div>
  );
}
