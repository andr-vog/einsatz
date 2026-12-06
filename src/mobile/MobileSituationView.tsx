"use client";

import {
  Badge,
  Button,
  Drawer,
  Group,
  Paper,
  Stack,
  Text,
} from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import Link from "next/link";
import { useState } from "react";
import { ExerciseBadge } from "@/frame-operations/ExerciseBadge";
import {
  ReadOnlySituationMap,
  type ReadOnlySituationMapData,
  type ReadOnlySituationMapSeams,
} from "@/map/ReadOnlySituationMap";
import { useMapFocus } from "@/map/useMapFocus";
import type {
  MobileIncident,
  MobileSituation,
} from "@/server/mobile/mobile-view";
import { StrengthFigures } from "@/strength/StrengthFigures";
import { berlinTimeOfDay, totalPersonsOf } from "@/strength/strength";
import { isTotalStale } from "@/strength/total";
import { formatBerlinShort } from "@/time/berlin-clock";
import { type UhsStationOccupancy, uhsSummary } from "@/uhs/uhs-section";
import { fmsStatusText, isFmsStatus } from "@/vehicles/fms";
import { StatusBadge } from "@/vehicles/VehiclePanel";

export type MobileSituationViewProps = ReadOnlySituationMapData &
  ReadOnlySituationMapSeams & {
    name: string;
    closedAt: Date | null;
    /** Übung/Test. */
    exercise?: boolean;
    situation: MobileSituation;
    /** Zahl der Patientenprotokolle; null ohne Patientenprotokoll. */
    patients: { open: number; total: number } | null;
    /** Je UHS die Belegung in Zahlen (Spezifikation 22); leer ohne. */
    uhs?: UhsStationOccupancy[];
  };

type Sheet = "einsaetze" | "kraefte" | null;

/**
 * Ein Rahmeneinsatz in der Mobilansicht: die Lagekarte nur lesend und live,
 * darunter große Knöpfe für die offenen Einsätze und die Kräfte.
 */
export function MobileSituationView({
  name,
  closedAt,
  exercise = false,
  situation,
  patients,
  uhs = [],
  ...map
}: MobileSituationViewProps) {
  const focus = useMapFocus(map.frameOperationDefaultView);
  const [sheet, setSheet] = useState<Sheet>(null);
  const count = situation.incidents.length;
  return (
    <ReadOnlySituationMap
      {...map}
      basePath="/m"
      focus={focus}
      onSelect={(target) => focus.jumpTo(target.lat, target.lng)}
      homeButtonBottom={(patients ? 164 : 136) + 24 * uhs.length}
    >
      <Paper
        pos="absolute"
        bottom={0}
        left={0}
        right={0}
        p="sm"
        radius={0}
        shadow="md"
        style={{ zIndex: 1000 }}
      >
        <Stack gap="xs">
          <Group gap="xs" wrap="nowrap">
            <Text size="lg" fw={700} c="dark.9" truncate>
              {name}
            </Text>
            <ExerciseBadge exercise={exercise} />
            {closedAt && (
              <Badge color="gray" variant="filled" style={{ flexShrink: 0 }}>
                Abgeschlossen
              </Badge>
            )}
          </Group>
          {patients && (
            <Text fw={600} c="dark.9">
              {`Patienten: ${patients.open} in Versorgung, ${patients.total} gesamt`}
            </Text>
          )}
          {uhs.map((u) => (
            <Text key={u.name} c="dark.9" truncate>
              {`${u.name}: ${uhsSummary(u)}`}
            </Text>
          ))}
          <Group gap="xs" wrap="nowrap">
            <Button
              component={Link}
              href="/m"
              variant="default"
              size="lg"
              px="sm"
              aria-label="Zur Übersicht"
              style={{ flexShrink: 0 }}
            >
              <IconArrowLeft size={24} />
            </Button>
            <Button
              size="lg"
              px="xs"
              style={{ flex: 1 }}
              onClick={() => setSheet("einsaetze")}
            >
              {`Einsätze (${count})`}
            </Button>
            <Button
              size="lg"
              px="xs"
              style={{ flex: 1 }}
              onClick={() => setSheet("kraefte")}
            >
              Kräfte
            </Button>
          </Group>
        </Stack>
      </Paper>
      <Drawer
        opened={sheet !== null}
        onClose={() => setSheet(null)}
        position="bottom"
        size="80%"
        title={
          <Text size="xl" fw={700}>
            {sheet === "kraefte" ? "Kräfte" : "Offene Einsätze"}
          </Text>
        }
        closeButtonProps={{ size: "xl", "aria-label": "Schließen" }}
        zIndex={1200}
      >
        {sheet === "einsaetze" && <Incidents incidents={situation.incidents} />}
        {sheet === "kraefte" && <Forces situation={situation} />}
      </Drawer>
    </ReadOnlySituationMap>
  );
}

function Incidents({ incidents }: { incidents: MobileIncident[] }) {
  if (incidents.length === 0) {
    return <Text size="lg">Keine offenen Einsätze.</Text>;
  }
  return (
    <Stack gap="sm" component="ul" p={0} m={0} style={{ listStyle: "none" }}>
      {incidents.map((incident) => (
        <Paper
          key={incident.number}
          component="li"
          withBorder
          p="sm"
          aria-label={`Einsatz ${incident.number}`}
        >
          <Stack gap={4}>
            <Group gap="xs" wrap="nowrap" align="flex-start">
              <Badge size="lg" color="red" variant="filled">
                {`E ${incident.number}`}
              </Badge>
              {incident.keyword && (
                <Badge size="lg" color="dark" variant="outline">
                  {incident.keyword}
                </Badge>
              )}
            </Group>
            <Text size="lg" fw={700} c="dark.9">
              {incident.title}
            </Text>
            {incident.address && <Text size="lg">{incident.address}</Text>}
            {incident.sectionName && (
              <Text c="dark.7">Abschnitt {incident.sectionName}</Text>
            )}
            <Text c="dark.7">
              {incident.callSigns.length > 0
                ? incident.callSigns.join(", ")
                : "Kein Fahrzeug zugewiesen"}
            </Text>
            <Text size="sm" c="dark.6">
              seit {formatBerlinShort(incident.openedAt)}
            </Text>
          </Stack>
        </Paper>
      ))}
    </Stack>
  );
}

function Forces({ situation }: { situation: MobileSituation }) {
  const { vehicles, strength } = situation;
  const stale = isTotalStale(strength, Date.now());
  return (
    <Stack gap="lg">
      <Stack gap="xs" component="section" aria-label="Fahrzeuge">
        <Text size="lg" fw={700}>
          Fahrzeuge: {vehicles.total.vehicles} (
          <StrengthFigures counts={vehicles.total.crew} />)
        </Text>
        <Stack gap={6} component="ul" p={0} m={0} style={{ listStyle: "none" }}>
          {vehicles.byStatus.map((row) => (
            <Group key={row.status} component="li" gap="sm" wrap="nowrap">
              <StatusBadge status={row.status} size="lg" />
              <Text size="lg" style={{ flex: 1 }}>
                {isFmsStatus(row.status)
                  ? fmsStatusText(row.status)
                  : "Unbekannt"}
              </Text>
              <Text size="lg" fw={700}>
                {row.vehicles}
              </Text>
            </Group>
          ))}
        </Stack>
      </Stack>
      <Stack gap={4} component="section" aria-label="Stellen">
        <Text size="lg" fw={700}>
          Stellen: {strength.stationCount}
        </Text>
        {strength.stationCount > 0 ? (
          <>
            <Text size="lg">
              <StrengthFigures counts={strength} />, +
              {strength.additionalPersonnel} zusätzlich,{" "}
              {totalPersonsOf(strength)} Personen
            </Text>
            {strength.oldestReportedAt && (
              <Text c={stale ? "red.8" : "dark.7"} fw={stale ? 700 : 400}>
                älteste Meldung {berlinTimeOfDay(strength.oldestReportedAt)}
                {stale ? " – veraltet" : ""}
              </Text>
            )}
          </>
        ) : (
          <Text c="dark.7">Keine Stärkemeldung.</Text>
        )}
      </Stack>
    </Stack>
  );
}
