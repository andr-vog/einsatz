"use client";

import { Badge, Button, Group, Paper, Text } from "@mantine/core";
import { useClipboardCopy } from "@/map/useClipboardCopy";
import { EntryRouteHeader } from "./EntryRouteHeader";
import type { QueuedEntry } from "./offline-queue";

const berlinTime = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));

/**
 * Ein neuer Eintrag, der noch auf dem Gerät liegt (Offline-Modus): Er hat noch
 * keine Nummer; die vergibt der Server beim Eingang. Hat der Server ihn
 * abgewiesen, steht er rot mit dem Grund da, und sein Text lässt sich
 * kopieren, bevor er verworfen wird: Nichts geht unbemerkt verloren. Ist
 * gerade ein anderer Name angemeldet (`signedIn`), wartet er, bis seiner es
 * wieder ist.
 */
export function QueuedJournalEntry({
  entry,
  signedIn,
  onDiscard,
}: {
  entry: QueuedEntry;
  signedIn?: string;
  onDiscard: () => void;
}) {
  const refused = entry.error !== undefined;
  const waitingFor =
    signedIn !== undefined && signedIn !== entry.device.author
      ? entry.device.author
      : null;
  const clipboard = useClipboardCopy();
  return (
    <Paper
      data-queued-entry
      withBorder
      p="sm"
      style={{
        borderStyle: "dashed",
        borderColor: refused
          ? "var(--mantine-color-red-6)"
          : "var(--mantine-color-orange-6)",
      }}
    >
      <Group justify="space-between" wrap="nowrap">
        <Group gap="xs">
          <Badge size="xs" color={refused ? "red" : "orange"} variant="light">
            {refused
              ? "nicht übertragen"
              : waitingFor
                ? `wartet auf Anmeldung von ${waitingFor}`
                : "wartet auf Verbindung"}
          </Badge>
          <Text size="xs" c="dimmed">
            erfasst {berlinTime(entry.device.recordedAt)}
          </Text>
        </Group>
        <Text size="xs" c="dimmed">
          {entry.device.author}
        </Text>
      </Group>
      <EntryRouteHeader route={entry.content} />
      <Text mt={4} style={{ whiteSpace: "pre-wrap" }}>
        {entry.content.text}
      </Text>
      {refused && (
        <>
          <Text size="sm" c="red" mt="xs">
            {entry.error}
          </Text>
          <Group gap="xs" mt="xs">
            <Button
              size="compact-sm"
              variant="light"
              onClick={() => void clipboard.copy(entry.content.text)}
            >
              {clipboard.status === "copied"
                ? "Kopiert"
                : clipboard.status === "failed"
                  ? "Kopieren nicht möglich"
                  : "Text kopieren"}
            </Button>
            <Button
              size="compact-sm"
              variant="subtle"
              color="red"
              onClick={onDiscard}
            >
              Verwerfen
            </Button>
          </Group>
        </>
      )}
    </Paper>
  );
}
