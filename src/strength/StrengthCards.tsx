"use client";

import {
  Anchor,
  Badge,
  Box,
  Button,
  Group,
  Paper,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconPencil } from "@tabler/icons-react";
import Link from "next/link";
import { useId } from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { IconButton } from "@/app/IconButton";
import { uhsSectionsLine, uhsSummary } from "@/uhs/uhs-section";
import { StrengthFigures } from "./StrengthFigures";
import type { StationView } from "./StrengthPanel";
import {
  berlinTimeOfDay,
  latestValidReport,
  STATION_KINDS,
  type StrengthCounts,
  totalPersonsOf,
} from "./strength";
import { isReportStale, isTotalStale, totalOf } from "./total";

export function TotalCard({
  stations,
  now,
  onReport,
  onShowHistory,
}: {
  stations: StationView[];
  now: number;
  onReport: () => Promise<ActionResult>;
  onShowHistory: () => void;
}) {
  const total = totalOf(stations.map((s) => s.reports));
  const hasValidReport = stations.some((s) => latestValidReport(s.reports));
  const [confirmationOpen, confirmation] = useDisclosure(false);
  const titleId = useId();

  return (
    <Paper component="section" aria-labelledby={titleId} withBorder p="sm">
      <ConfirmationModal
        opened={confirmationOpen}
        onClose={confirmation.close}
        title="Gesamtstärke melden"
        confirmLabel="Melden"
        confirmColor="blue"
        onConfirm={onReport}
      >
        <Counts counts={total} />
        <Text>
          Die Summe wird als Gesamtstärke ins Einsatztagebuch eingetragen.
        </Text>
      </ConfirmationModal>
      <Stack gap={4}>
        <Group justify="space-between" wrap="nowrap">
          <Title id={titleId} order={3} size="h5">
            Summe
          </Title>
          {total.oldestReportedAt && (
            <ReportTime
              label="älteste Meldung "
              time={total.oldestReportedAt}
              stale={isTotalStale(total, now)}
            />
          )}
        </Group>
        <Counts counts={total} />
        <Group gap="xs">
          <Button disabled={!hasValidReport} onClick={confirmation.open}>
            Gesamtstärke melden
          </Button>
          <Button
            variant="default"
            disabled={!hasValidReport}
            onClick={onShowHistory}
          >
            Verlauf
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}

export function StationCard({
  station,
  now,
  onRename,
  symbol,
  devices,
}: {
  station: StationView;
  now: number;
  onRename: () => void;
  /** Das Kartenzeichen eines Bereitstellungsraums, zum Ändern. */
  symbol?: { label: string | null; onChange: () => void };
  /** Die Raumgeräte eines Bereitstellungsraums, für die Führung. */
  devices?: { count: number; onManage: () => void };
}) {
  const latest = latestValidReport(station.reports);
  return (
    <Stack gap={4}>
      <Group justify="space-between" wrap="nowrap">
        <Title order={3} size="h5" miw={0} style={{ overflowWrap: "anywhere" }}>
          {/* Ohne eigenen Handler: der Klick (auch per Tastatur) erreicht die Karte. */}
          <UnstyledButton fw="inherit" fz="inherit">
            {station.name}
          </UnstyledButton>
          {station.kind && station.kind !== "stelle" && (
            <Badge ml="xs" size="sm" variant="light" color="gray">
              {STATION_KINDS[station.kind]}
            </Badge>
          )}
        </Title>
        <Group gap="xs" wrap="nowrap">
          {latest && (
            <ReportTime
              time={latest.reportedAt}
              stale={isReportStale(latest, now)}
            />
          )}
          <IconButton
            variant="subtle"
            color="gray"
            label={`${station.name} umbenennen`}
            onClick={(e) => {
              e.stopPropagation();
              onRename();
            }}
          >
            <IconPencil size={16} />
          </IconButton>
        </Group>
      </Group>
      {latest ? (
        <>
          <Counts counts={latest} />
          {latest.note && <Text size="sm">{latest.note}</Text>}
        </>
      ) : (
        <Text size="sm" c="dimmed">
          noch keine Meldung
        </Text>
      )}
      {station.people && station.people.length > 0 && (
        <Box aria-label={`Eingeteilt in ${station.name}`}>
          {station.people.map((line) => (
            <Text key={line} size="xs" c="dimmed">
              {line}
            </Text>
          ))}
        </Box>
      )}
      {station.uhs && (
        <Box>
          <Text size="sm">{uhsSummary(station.uhs)}</Text>
          {station.uhs.patients > 0 && (
            <Text size="xs" c="dimmed">
              {uhsSectionsLine(station.uhs)}
            </Text>
          )}
        </Box>
      )}
      {station.boardHref && (
        <Anchor
          component={Link}
          href={station.boardHref}
          size="sm"
          w="fit-content"
          onClick={(e) => e.stopPropagation()}
        >
          Belegung öffnen
        </Anchor>
      )}
      {station.roomHref && (
        <Anchor
          component={Link}
          href={station.roomHref}
          size="sm"
          w="fit-content"
          onClick={(e) => e.stopPropagation()}
        >
          Raumansicht öffnen
        </Anchor>
      )}
      {symbol && (
        <Group gap={4} wrap="nowrap" align="flex-start">
          <Text size="sm" c="dimmed" miw={0} style={{ flex: 1 }}>
            {`Kartenzeichen: ${symbol.label ?? "keins"}`}
          </Text>
          <Button
            variant="subtle"
            size="compact-xs"
            style={{ flexShrink: 0 }}
            aria-label={`Kartenzeichen von ${station.name} ändern`}
            onClick={(e) => {
              e.stopPropagation();
              symbol.onChange();
            }}
          >
            ändern
          </Button>
        </Group>
      )}
      {devices && (
        <Group gap={4} wrap="nowrap" align="flex-start">
          <Text size="sm" c="dimmed" miw={0} style={{ flex: 1 }}>
            {`Raumgeräte: ${devices.count === 0 ? "keins" : `${devices.count} angemeldet`}`}
          </Text>
          <Button
            variant="subtle"
            size="compact-xs"
            style={{ flexShrink: 0 }}
            aria-label={`Raumgeräte von ${station.name} verwalten`}
            onClick={(e) => {
              e.stopPropagation();
              devices.onManage();
            }}
          >
            verwalten
          </Button>
        </Group>
      )}
    </Stack>
  );
}

/** Uhrzeit einer Meldung; veraltete hervorgehoben. */
function ReportTime({
  label = "",
  time,
  stale,
}: {
  label?: string;
  time: Date | string;
  stale: boolean;
}) {
  return (
    <Text
      size="xs"
      c={stale ? "red" : "dimmed"}
      fw={stale ? 700 : undefined}
      data-stale={stale || undefined}
    >
      {`${label}${berlinTimeOfDay(time)}`}
    </Text>
  );
}

function Counts({ counts }: { counts: StrengthCounts }) {
  return (
    <Group gap="xs" align="baseline">
      <Text fw={700} size="lg">
        <StrengthFigures counts={counts} />
      </Text>
      <Text size="sm" c="dimmed">
        {`+${counts.additionalPersonnel} zusätzlich`}
      </Text>
      <Text size="sm" c="dimmed">
        {`${totalPersonsOf(counts)} Personen`}
      </Text>
    </Group>
  );
}
