"use client";

import { Badge, Button, Group, Paper, Text } from "@mantine/core";
import { useState } from "react";
import { useClipboardCopy } from "@/map/useClipboardCopy";
import { EntryRouteHeader } from "./EntryRouteHeader";
import { isStuck, type QueuedEntry } from "./offline-queue";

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
 * wieder ist. Scheitert sein Versand wiederholt technisch, „hängt“ er: Er wird
 * weiter versucht, sein Text lässt sich aber schon kopieren. Verworfen wird
 * nur nach ausdrücklicher Bestätigung. `showTarget` nennt das ETB, für das er
 * erfasst wurde (unter „Mein Dienst“, wo es nicht aus dem Umfeld hervorgeht).
 */
export function QueuedJournalEntry({
  entry,
  signedIn,
  onDiscard,
  showTarget = false,
}: {
  entry: QueuedEntry;
  signedIn?: string;
  onDiscard: () => void;
  showTarget?: boolean;
}) {
  const refused = entry.error !== undefined;
  const stuck = isStuck(entry);
  const [confirming, setConfirming] = useState(false);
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
        borderColor:
          refused || stuck
            ? "var(--mantine-color-red-6)"
            : "var(--mantine-color-orange-6)",
      }}
    >
      <Group justify="space-between" wrap="nowrap">
        <Group gap="xs">
          <Badge
            size="xs"
            color={refused || stuck ? "red" : "orange"}
            variant="light"
          >
            {refused
              ? "nicht übertragen"
              : stuck
                ? "Übertragung scheitert wiederholt"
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
      {showTarget && (
        <Text size="xs" c="dimmed">
          für {entry.target?.label ?? "ein ETB auf diesem Gerät"}
        </Text>
      )}
      <EntryRouteHeader route={entry.content} />
      <Text mt={4} style={{ whiteSpace: "pre-wrap" }}>
        {entry.content.text}
      </Text>
      {stuck && (
        <Text size="sm" c="red" mt="xs">
          Der Server nimmt diesen Eintrag gerade nicht an; er wird weiter
          versucht. Text sicherheitshalber kopieren oder auf Papier sichern.
        </Text>
      )}
      {refused && (
        <Text size="sm" c="red" mt="xs">
          {entry.error}
        </Text>
      )}
      {(refused || stuck) && (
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
          {refused && !confirming && (
            <Button
              size="compact-sm"
              variant="subtle"
              color="red"
              onClick={() => setConfirming(true)}
            >
              Verwerfen
            </Button>
          )}
        </Group>
      )}
      {refused && confirming && (
        <Group gap="xs" mt="xs">
          <Text size="sm">
            Endgültig verwerfen? Der Text steht dann nirgends mehr.
          </Text>
          <Button size="compact-sm" color="red" onClick={onDiscard}>
            Ja, verwerfen
          </Button>
          <Button
            size="compact-sm"
            variant="default"
            onClick={() => setConfirming(false)}
          >
            Abbrechen
          </Button>
        </Group>
      )}
    </Paper>
  );
}
