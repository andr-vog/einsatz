"use client";

import { Button, Group, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { formatDecimalDegrees, formatDegreesMinutes } from "./coordinates";
import {
  type LocationServices,
  type NearestAddressResult,
  SERVER_UNREACHABLE,
  WHAT3WORDS_NOT_CONFIGURED,
  type What3WordsResult,
} from "./location-services";
import { formatMgrs } from "./mgrs";
import { useClipboardCopy } from "./useClipboardCopy";
import type { LatLng } from "./view";

/**
 * Die Standortanzeige: ein Punkt der Lagekarte in Dezimalgrad, Grad und
 * Dezimalminuten und als MGRS, jede Angabe zum Kopieren; das rechnet der
 * Browser selbst. Mit `services` (nicht im Ansichtslink) dazu What3Words und
 * die nächste Adresse, beide erst auf Knopfdruck.
 */
export function LocationInfo({
  position,
  services,
  onCreateIncident,
}: {
  position: LatLng;
  services?: LocationServices;
  /** „Einsatz hier anlegen“; ohne gibt es den Knopf nicht (Ansichtslink). */
  onCreateIncident?: (position: LatLng) => void;
}) {
  // Ein neuer Punkt beginnt ohne die Antworten und den Kopierstatus des alten.
  return (
    <LocationDetails
      key={`${position.lat},${position.lng}`}
      position={position}
      services={services}
      onCreateIncident={onCreateIncident}
    />
  );
}

function LocationDetails({
  position,
  services,
  onCreateIncident,
}: {
  position: LatLng;
  services?: LocationServices;
  onCreateIncident?: (position: LatLng) => void;
}) {
  const rows = [
    { label: "Dezimalgrad", value: formatDecimalDegrees(position) },
    { label: "Grad/Minuten", value: formatDegreesMinutes(position) },
    { label: "MGRS", value: formatMgrs(position) },
  ];
  const what3words = services?.what3words;
  return (
    // Klicks hier gelten nicht der Karte darunter. Schließt ein Knopf die
    // Anzeige, ist er schon aus dem Popup gelöst, wenn der Klick die Karte
    // erreicht; Leaflet hielte ihn dann für einen Klick auf freie Fläche.
    <Stack gap={6} miw={220} onClick={(event) => event.stopPropagation()}>
      {rows.map((row) => (
        <LocationRow key={row.label} label={row.label} value={row.value} />
      ))}
      {services && (
        <>
          <OnRequest
            label="What3Words"
            ask={what3words ? () => what3words.wordsAt(position) : null}
            show={(square) => ({
              value: `///${square.words}`,
              note: square.nearestPlace ? `nahe ${square.nearestPlace}` : null,
            })}
          />
          <OnRequest
            label="Nächste Adresse"
            ask={() => services.nearestAddress(position)}
            show={(address) => ({ value: address.label, note: null })}
          />
        </>
      )}
      {onCreateIncident && (
        <Button
          size="compact-xs"
          variant="filled"
          onClick={() => onCreateIncident(position)}
        >
          Einsatz hier anlegen
        </Button>
      )}
    </Stack>
  );
}

/**
 * Eine Angabe, die ein Dienst liefert: erst ein Knopf, nach der Antwort die
 * Zeile zum Kopieren oder der Hinweis. Ohne `ask` ist der Dienst nicht
 * eingerichtet.
 */
function OnRequest<T extends What3WordsResult | NearestAddressResult>({
  label,
  ask,
  show,
}: {
  label: string;
  ask: (() => Promise<T>) | null;
  show: (answer: Exclude<T, { error: string }>) => {
    value: string;
    note: string | null;
  };
}) {
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<T | null>(null);
  if (answer && !("error" in answer)) {
    const { value, note } = show(answer as Exclude<T, { error: string }>);
    return <LocationRow label={label} value={value} note={note} />;
  }
  return (
    <div>
      <Button
        size="compact-xs"
        variant="light"
        disabled={!ask}
        loading={busy}
        onClick={async () => {
          if (!ask) return;
          setBusy(true);
          try {
            setAnswer(await ask());
          } catch {
            setAnswer({ error: SERVER_UNREACHABLE } as T);
          } finally {
            setBusy(false);
          }
        }}
      >
        {label}
      </Button>
      {!ask && (
        <Text size="xs" c="dimmed">
          {WHAT3WORDS_NOT_CONFIGURED}
        </Text>
      )}
      {answer && "error" in answer && (
        <Text size="xs" c="orange.8" role="status">
          {answer.error}
        </Text>
      )}
    </div>
  );
}

function LocationRow({
  label,
  value,
  note = null,
}: {
  label: string;
  value: string | null;
  note?: string | null;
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
      {note && (
        <Text size="xs" c="dimmed">
          {note}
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
