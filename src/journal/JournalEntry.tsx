"use client";

import { Badge, Box, Group, Menu, Paper, Text } from "@mantine/core";
import { IconArrowBackUp } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { IconButton } from "@/app/IconButton";
import { EntryRouteHeader } from "@/journal/EntryRouteHeader";
import type { EntryRoute } from "@/journal/entry-route";
import {
  canAnnulEntry,
  canCorrectEntry,
  isAutomaticEntry,
  type JournalEntryType,
} from "@/journal/entry-type";
import type { JournalEntryState } from "@/server/journal/journal";

interface JournalRevisionView extends EntryRoute {
  text: string;
  author: string | null;
  createdAt: string;
}

export interface JournalEntryView extends EntryRoute {
  id: string;
  /** Die Nummer im ETB; in einer zusammengeführten Ansicht die Reihenfolge. */
  number: number;
  /** Die angezeigte Nummer, wenn sie von `number` abweicht (etwa „R 3“). */
  numberLabel?: string;
  createdAt: string;
  text: string;
  type: JournalEntryType;
  state: JournalEntryState;
  author: string | null;
  editedAt: string | null;
  annulledAt: string | null;
  annulledBy: string | null;
  revisions: JournalRevisionView[];
  /** Offline auf dem Gerät erfasst (Uhr des Geräts); sonst null oder fehlend. */
  recordedAt?: string | null;
  /** Erst nach dem Abschluss nachgetragen (Nachtrag nach Abschluss). */
  afterClose?: boolean;
}

/** Ein Eintrag im ETB samt seinen früheren Fassungen und seinem Menü. */
export function JournalEntry({
  entry,
  onOpenCorrection,
  onOpenAnnulConfirmation,
  onReply,
  correction,
  readOnly = false,
}: {
  entry: JournalEntryView;
  /** Ohne Menü: das ETB eines abgeschlossenen Einsatzes. */
  readOnly?: boolean;
  onOpenCorrection: () => void;
  onOpenAnnulConfirmation: () => void;
  /** „Antworten“: ein neuer Eintrag mit vertauschtem Von und An. */
  onReply?: () => void;
  /** Die offene Korrektur des Eintrags; solange sie offen ist, fehlt sein Menü. */
  correction?: ReactNode;
}) {
  const isAuto = isAutomaticEntry(entry.type);
  const isValid = entry.state === "gueltig";
  const canCorrect = isValid && canCorrectEntry(entry.type);
  const canAnnul = isValid && canAnnulEntry(entry.type);
  const canReply =
    isValid && !readOnly && Boolean(entry.sender || entry.recipient);
  return (
    <Paper data-entry withBorder p="sm">
      <Group justify="space-between" wrap="nowrap">
        <Group gap="xs">
          <Text fw={700}>#{shownNumber(entry)}</Text>
          {entry.recordedAt && (
            <Text size="xs" c="orange">
              {`offline erfasst ${berlinTime(entry.recordedAt)}, ${
                entry.afterClose
                  ? "nach Abschluss nachgetragen"
                  : "nachgetragen"
              }`}
            </Text>
          )}
          <Text size="xs" c="dimmed">
            {berlinTime(entry.createdAt)}
          </Text>
          {isAuto && (
            <Badge size="xs" variant="light" color="gray">
              automatisch
            </Badge>
          )}
        </Group>
        <Group gap="xs" wrap="nowrap">
          {entry.author && (
            <Text size="xs" c="dimmed">
              {entry.author}
            </Text>
          )}
          {onReply && canReply && (
            <IconButton
              variant="subtle"
              color="gray"
              label={`Antworten auf Eintrag #${shownNumber(entry)}`}
              hint="Antworten: neuer Eintrag mit vertauschtem Von und An"
              onClick={onReply}
            >
              <IconArrowBackUp size={16} />
            </IconButton>
          )}
          {canAnnul && !correction && !readOnly && (
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <IconButton
                  variant="subtle"
                  color="gray"
                  label={`Aktionen für Eintrag #${shownNumber(entry)}`}
                >
                  ⋯
                </IconButton>
              </Menu.Target>
              <Menu.Dropdown>
                {canCorrect && (
                  <Menu.Item onClick={onOpenCorrection}>Korrigieren</Menu.Item>
                )}
                <Menu.Item color="red" onClick={onOpenAnnulConfirmation}>
                  Annullieren …
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          )}
        </Group>
      </Group>

      {entry.revisions.map((rev, index) => (
        // Revisionen tragen weder id noch seq und werden nur angehängt
        // (nie umsortiert/entfernt); der Index innerhalb des Eintrags ist
        // daher ein stabiler, kollisionsfreier Key – anders als der
        // Zeitstempel, den zwei Fassungen teilen können.
        // biome-ignore lint/suspicious/noArrayIndexKey: append-only, stable index
        <Box key={`${entry.id}-${index}`} c="dimmed">
          <EntryRouteHeader route={rev} struck />
          <Text size="sm" mt={4} style={KEEP_LINE_BREAKS}>
            <del>{rev.text}</del>
            {rev.author && ` – ${rev.author}, ${berlinTime(rev.createdAt)}`}
          </Text>
        </Box>
      ))}

      <EntryRouteHeader route={entry} struck={entry.state === "annulliert"} />
      {entry.state === "annulliert" ? (
        <Text mt={4} style={KEEP_LINE_BREAKS}>
          <del>{entry.text}</del>
        </Text>
      ) : (
        <Text mt={4} style={KEEP_LINE_BREAKS}>
          {entry.text}
        </Text>
      )}

      {entry.state === "annulliert" && entry.annulledAt && (
        <Text size="xs" c="dimmed">
          annulliert
          {entry.annulledBy && ` – ${entry.annulledBy},`}{" "}
          {berlinTime(entry.annulledAt)}
        </Text>
      )}

      {entry.state === "gueltig" && entry.editedAt && (
        <Text size="xs" c="dimmed">
          korrigiert {berlinTime(entry.editedAt)}
        </Text>
      )}

      {correction && <Box mt="xs">{correction}</Box>}
    </Paper>
  );
}

/** Zeilenumbrüche im Text eines Eintrags bleiben, wie sie eingegeben wurden. */
const KEEP_LINE_BREAKS = { whiteSpace: "pre-wrap" } as const;

const berlinTime = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));

/** Die Nummer, die ein Eintrag im ETB zeigt. */
export const shownNumber = (
  entry: Pick<JournalEntryView, "number" | "numberLabel">,
) => entry.numberLabel ?? String(entry.number);
