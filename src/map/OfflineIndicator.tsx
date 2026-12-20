"use client";

import { Badge, Button, Popover, Stack, Text } from "@mantine/core";
import { IconCloudUpload, IconWifiOff } from "@tabler/icons-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { IconButton } from "@/app/IconButton";
import { useOnline } from "@/app/useOnline";
import {
  noQueuedEntries,
  queueAsText,
  queuedEntries,
  subscribeQueue,
} from "@/journal/offline-queue";
import { useClipboardCopy } from "./useClipboardCopy";

export const CONNECTION_LOST_LABEL =
  "Verbindung getrennt – wird automatisch wiederhergestellt";

const clock = (date: Date) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    timeStyle: "short",
  }).format(date);

/** Mit Sekunden: So sieht man, dass der Stand gerade erst bestätigt wurde. */
const clockWithSeconds = (date: Date) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    timeStyle: "medium",
  }).format(date);

const entries = (n: number) => (n === 1 ? "1 Eintrag" : `${n} Einträge`);

/**
 * Der Offline-Hinweis im Kopf der Lageansicht: orange, solange der Server
 * nicht erreichbar ist (Live-Verbindung getrennt oder der Browser meldet kein
 * Netz), mit der Uhrzeit seit wann und wie viele ETB-Einträge auf dem Gerät
 * warten. Danach, solange noch Einträge übertragen werden, blau; ein
 * abgewiesener Eintrag rot. Sonst ein leises „Live · 14:32:18“ mit dem
 * zuletzt bestätigten Stand, oder gelb „Verbindung wird aufgebaut“, solange
 * die erste Live-Verbindung noch nicht steht (Spezifikation 27): Der Zustand
 * der Verbindung ist immer zu sehen. `loadedAt` ist, wann die
 * angezeigte Lage geladen wurde; ohne Verbindung ist das ihr Stand. `compact`
 * (Handy) zeigt nur das Symbol. Liegen Einträge auf dem Gerät, lassen sie sich
 * alle als Text kopieren: der Rückfall, wenn sie sonst nirgends hinkommen.
 */
export function OfflineIndicator({
  connected,
  connecting = false,
  loadedAt,
  compact = false,
}: {
  connected: boolean;
  /** Die erste Live-Verbindung steht noch nicht. */
  connecting?: boolean;
  loadedAt?: Date;
  compact?: boolean;
}) {
  const online = useOnline() && connected;
  const queue = useSyncExternalStore(
    subscribeQueue,
    queuedEntries,
    noQueuedEntries,
  );
  const waiting = queue.filter((e) => e.error === undefined).length;
  const refused = queue.length - waiting;
  const [since, setSince] = useState<Date | null>(null);
  const clipboard = useClipboardCopy();
  useEffect(() => {
    setSince((current) => (online ? null : (current ?? new Date())));
  }, [online]);

  if (online && queue.length === 0) {
    const at = loadedAt ? clockWithSeconds(loadedAt) : null;
    if (connecting) {
      return (
        <Badge
          variant="dot"
          color="yellow"
          size={compact ? "xs" : "sm"}
          role="status"
          aria-label={`Verbindung wird aufgebaut${at ? `, Stand ${at}` : ""}`}
        >
          {compact ? "Verbindung …" : "Verbindung wird aufgebaut"}
        </Badge>
      );
    }
    return (
      <Badge
        variant="dot"
        color="green"
        size={compact ? "xs" : "sm"}
        // Ohne Rolle lesen Bildschirmleser das aria-label eines div nicht vor.
        role="status"
        aria-label={`Live verbunden${at ? `, zuletzt geladen ${at}` : ""}`}
      >
        {compact || !at ? "Live" : `Live · ${at}`}
      </Badge>
    );
  }

  // Ohne Verbindung zeigt die Lage, was zuletzt geladen wurde.
  const shownAt = loadedAt ?? since;
  const color = !online ? "orange" : refused > 0 ? "red" : "blue";
  const label = !online
    ? CONNECTION_LOST_LABEL
    : refused > 0
      ? `${entries(refused)} nicht übertragen`
      : `${entries(waiting)} ${waiting === 1 ? "wird" : "werden"} übertragen`;
  const short = !online
    ? `Offline${loadedAt ? ` · Stand ${clock(loadedAt)}` : since ? ` seit ${clock(since)}` : ""}${waiting > 0 ? ` · ${waiting} warten` : ""}`
    : label;
  const Icon = online ? IconCloudUpload : IconWifiOff;

  return (
    <Popover position="bottom" withArrow width={320}>
      <Popover.Target>
        {compact ? (
          <IconButton color={color} variant="light" label={label}>
            <Icon size={18} />
          </IconButton>
        ) : (
          <Button
            size="xs"
            color={color}
            variant="light"
            aria-label={label}
            leftSection={<Icon size={16} />}
          >
            {short}
          </Button>
        )}
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs">
          <Text size="sm" fw={600}>
            {label}
          </Text>
          {!online && (
            <Text size="sm">
              Die Lage zeigt den Stand
              {shownAt ? ` von ${clock(shownAt)}` : ""}. Das ETB lässt sich
              weiter schreiben: Neue Einträge warten auf diesem Gerät und gehen
              automatisch nach, sobald die Verbindung zurück ist. Bearbeiten und
              Annullieren gehen erst wieder online.
            </Text>
          )}
          {waiting > 0 && (
            <Text size="sm">
              {entries(waiting)} {waiting === 1 ? "wartet" : "warten"} auf
              diesem Gerät.
            </Text>
          )}
          {refused > 0 && (
            <Text size="sm" c="red">
              {entries(refused)} hat der Server abgewiesen. Sie stehen rot im
              ETB; dort lässt sich ihr Text kopieren.
            </Text>
          )}
          {queue.length > 0 && (
            <Button
              size="compact-sm"
              variant="light"
              onClick={() => void clipboard.copy(queueAsText(queue))}
            >
              {clipboard.status === "copied"
                ? "Kopiert"
                : clipboard.status === "failed"
                  ? "Kopieren nicht möglich"
                  : "Alle Einträge kopieren"}
            </Button>
          )}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
