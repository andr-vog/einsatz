"use client";

import {
  ActionIcon,
  Badge,
  Button,
  Card,
  Group,
  Menu,
  Modal,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconDots } from "@tabler/icons-react";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import type { Crew } from "@/masterdata/master-data";
import { formatStrength } from "@/strength/strength";
import {
  type AssignmentFunction,
  DEFAULT_STRENGTH,
  FUNCTIONS_OF,
  functionLabel,
  type PlaceKind,
  STRENGTHS,
  type Strength,
} from "./assignment-functions";

export interface PersonView {
  userId: string;
  displayName: string;
  /** Vorab angelegt, ohne Zugang: kann eingeteilt werden, sich aber nicht anmelden. */
  hasAccess: boolean;
}

export interface AssignedPersonView extends PersonView {
  function: AssignmentFunction;
  strength: Strength;
}

export interface AssignmentBoardView {
  present: PersonView[];
  fuehrung: AssignedPersonView[];
  vehicles: {
    id: string;
    callSign: string;
    vehicleType: string;
    trupp: boolean;
    crew: Crew;
    crewByHand: boolean;
    people: AssignedPersonView[];
  }[];
  stations: {
    id: string;
    name: string;
    kind: "uhs" | "bereitstellungsraum";
    people: AssignedPersonView[];
  }[];
}

export type AssignmentTargetView =
  | { place: "fuehrung" }
  | { place: "fahrzeug"; vehicleId: string }
  | { place: "stelle"; stationId: string };

export interface AssignmentPanelProps {
  board: AssignmentBoardView;
  /** Wer sich einteilen lässt und noch nicht anwesend ist. */
  absent: PersonView[];
  onAssign: (input: {
    userId: string;
    target: AssignmentTargetView;
    function: AssignmentFunction;
    strength: Strength;
  }) => Promise<ActionResult>;
  onEnd: (userId: string, leave: boolean) => Promise<ActionResult>;
  onAddPresent: (userId: string) => Promise<ActionResult>;
  onCrewFromAssignments: (vehicleId: string) => Promise<ActionResult>;
  /** Abgeschlossener Rahmeneinsatz: nur ansehen. */
  readOnly?: boolean;
  /** Ortsfeste Geräte (Funktionskonten); fehlt, wenn es keine gibt. */
  devices?: DevicesView;
}

export interface DeviceItemView {
  userId: string;
  name: string;
  /** Anzeige, UHS-Tablet oder BR-Tablet. */
  kind: "anzeige" | "uhs" | "bereitstellungsraum";
  /** Bei einem anderen offenen Rahmeneinsatz zugeteilt: dessen Nummer. */
  elsewhere: string | null;
  /** UHS- bzw. BR-Tablet hier: seine Stelle. */
  stationName: string | null;
}

export interface DevicesView {
  allocated: DeviceItemView[];
  available: DeviceItemView[];
  /** Teilt zu, ein UHS-Tablet der UHS `stationId`. */
  onAllocate: (userId: string, stationId?: string) => Promise<ActionResult>;
  onEnd: (userId: string) => Promise<ActionResult>;
}

/** Eine Stelle der Tafel, als Wert für die Auswahl „Stelle“. */
interface Place {
  key: string;
  label: string;
  kind: PlaceKind;
  trupp: boolean;
  target: AssignmentTargetView;
}

function placesOf(board: AssignmentBoardView): Place[] {
  return [
    {
      key: "fuehrung",
      label: "Führung",
      kind: "fuehrung",
      trupp: false,
      target: { place: "fuehrung" },
    },
    ...board.vehicles.map(
      (v): Place => ({
        key: `fahrzeug:${v.id}`,
        label: `${v.callSign} (${v.vehicleType})`,
        kind: "fahrzeug",
        trupp: v.trupp,
        target: { place: "fahrzeug", vehicleId: v.id },
      }),
    ),
    ...board.stations.map(
      (s): Place => ({
        key: `stelle:${s.id}`,
        label: s.name,
        kind: s.kind,
        trupp: false,
        target: { place: "stelle", stationId: s.id },
      }),
    ),
  ];
}

/**
 * Einteilungstafel (Spezifikation 24): Anwesende, Führung, je Fahrzeug oder
 * Trupp, je UHS und Bereitstellungsraum, wer dort in welcher Funktion
 * eingeteilt ist. Admin und Führung teilen ein, wechseln und beenden.
 */
export function AssignmentPanel({
  board,
  absent,
  onAssign,
  onEnd,
  onAddPresent,
  onCrewFromAssignments,
  readOnly = false,
  devices,
}: AssignmentPanelProps) {
  const action = useActionRunner();
  const [editing, setEditing] = useState<{
    person: PersonView;
    current?: {
      place: string;
      function: AssignmentFunction;
      strength: Strength;
    };
  } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const places = placesOf(board);

  const person = (
    p: PersonView & Partial<AssignedPersonView>,
    placeKey: string | null,
    trupp = false,
  ) => (
    <Group key={p.userId} justify="space-between" wrap="nowrap" gap="xs">
      <Stack gap={0} style={{ minWidth: 0 }}>
        <Text size="sm" style={{ overflowWrap: "anywhere" }}>
          {p.displayName}
        </Text>
        <Group gap={4}>
          {p.function && (
            <Text size="xs" c="dimmed">
              {functionLabel(p.function, { trupp })} ({p.strength})
            </Text>
          )}
          {!p.hasAccess && (
            <Badge size="xs" variant="light" color="gray">
              ohne Zugang
            </Badge>
          )}
        </Group>
      </Stack>
      {!readOnly && (
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={`Einteilung ${p.displayName}`}
            >
              <IconDots size={16} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item
              onClick={() =>
                setEditing({
                  person: p,
                  current:
                    placeKey && p.function && p.strength
                      ? {
                          place: placeKey,
                          function: p.function,
                          strength: p.strength,
                        }
                      : undefined,
                })
              }
            >
              {placeKey ? "Umteilen" : "Einteilen"}
            </Menu.Item>
            {placeKey && (
              <Menu.Item
                onClick={() => action.run(() => onEnd(p.userId, false))}
              >
                Einteilung beenden
              </Menu.Item>
            )}
            <Menu.Item
              color="red"
              onClick={() => action.run(() => onEnd(p.userId, true))}
            >
              Nicht mehr anwesend
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      )}
    </Group>
  );

  const empty = (
    <Text size="xs" c="dimmed">
      Niemand eingeteilt
    </Text>
  );

  return (
    <Stack gap="md">
      <ErrorAlert error={action.error} onClose={() => action.setError(null)} />
      <SimpleGrid
        type="container"
        cols={{ base: 1, "28rem": 2, "50rem": 3 }}
        spacing="sm"
      >
        <Card withBorder padding="sm" aria-label="Anwesend">
          <Title order={5} mb="xs">
            Anwesend, nicht eingeteilt ({board.present.length})
          </Title>
          <Stack gap="xs">
            {board.present.map((p) => person(p, null))}
            {board.present.length === 0 && (
              <Text size="xs" c="dimmed">
                Niemand. Helfer melden sich über den Registrierungs-QR an oder
                werden hier eingetragen.
              </Text>
            )}
            {!readOnly && (
              <Group gap="xs" wrap="nowrap" align="flex-end">
                <Select
                  style={{ flex: 1 }}
                  size="xs"
                  label="Person eintragen"
                  placeholder="Name suchen"
                  searchable
                  clearable
                  nothingFoundMessage="Niemand gefunden"
                  data={absent.map((p) => ({
                    value: p.userId,
                    label: p.displayName,
                  }))}
                  value={adding}
                  onChange={setAdding}
                />
                <Button
                  size="xs"
                  disabled={!adding || action.busy}
                  onClick={async () => {
                    const id = adding;
                    if (!id) return;
                    const result = await action.run(() => onAddPresent(id));
                    if (result && !result.error) setAdding(null);
                  }}
                >
                  Eintragen
                </Button>
              </Group>
            )}
          </Stack>
        </Card>

        <Card withBorder padding="sm" aria-label="Führung">
          <Title order={5} mb="xs">
            Führung
          </Title>
          <Stack gap="xs">
            {board.fuehrung.map((p) => person(p, "fuehrung"))}
            {board.fuehrung.length === 0 && empty}
          </Stack>
        </Card>

        {board.vehicles.map((v) => (
          <Card key={v.id} withBorder padding="sm" aria-label={v.callSign}>
            <Group justify="space-between" mb="xs" wrap="nowrap">
              <Title order={5} style={{ overflowWrap: "anywhere" }}>
                {v.callSign}{" "}
                <Text span size="xs" c="dimmed">
                  {v.trupp ? "Trupp" : v.vehicleType}
                </Text>
              </Title>
              <Group gap={4} wrap="nowrap">
                <Text size="xs">{formatStrength(v.crew)}</Text>
                {v.crewByHand && (
                  <Badge size="xs" variant="light" color="orange">
                    von Hand
                  </Badge>
                )}
              </Group>
            </Group>
            <Stack gap="xs">
              {v.people.map((p) => person(p, `fahrzeug:${v.id}`, v.trupp))}
              {v.people.length === 0 && empty}
              {v.crewByHand && !readOnly && (
                <Button
                  size="compact-xs"
                  variant="subtle"
                  disabled={action.busy}
                  onClick={() => action.run(() => onCrewFromAssignments(v.id))}
                >
                  Besatzung aus Einteilung übernehmen
                </Button>
              )}
            </Stack>
          </Card>
        ))}

        {board.stations.map((s) => (
          <Card key={s.id} withBorder padding="sm" aria-label={s.name}>
            <Title order={5} mb="xs" style={{ overflowWrap: "anywhere" }}>
              {s.name}{" "}
              <Text span size="xs" c="dimmed">
                {s.kind === "uhs" ? "UHS" : "Bereitstellungsraum"}
              </Text>
            </Title>
            <Stack gap="xs">
              {s.people.map((p) => person(p, `stelle:${s.id}`))}
              {s.people.length === 0 && empty}
            </Stack>
          </Card>
        ))}
        {devices &&
          (devices.allocated.length > 0 ||
            (!readOnly && devices.available.length > 0)) && (
            <DevicesCard
              devices={devices}
              stations={board.stations}
              readOnly={readOnly}
            />
          )}
      </SimpleGrid>

      {editing && (
        <AssignDialog
          person={editing.person}
          current={editing.current}
          places={places}
          onClose={() => setEditing(null)}
          onAssign={onAssign}
        />
      )}
    </Stack>
  );
}

function AssignDialog({
  person,
  current,
  places,
  onClose,
  onAssign,
}: {
  person: PersonView;
  current?: { place: string; function: AssignmentFunction; strength: Strength };
  places: Place[];
  onClose: () => void;
  onAssign: AssignmentPanelProps["onAssign"];
}) {
  const action = useActionRunner();
  const [placeKey, setPlaceKey] = useState<string | null>(
    current?.place ?? null,
  );
  const place = places.find((p) => p.key === placeKey) ?? null;
  const [fn, setFn] = useState<AssignmentFunction | null>(
    current?.function ?? null,
  );
  const [strength, setStrength] = useState<Strength | null>(
    current?.strength ?? null,
  );
  const functions = place ? FUNCTIONS_OF[place.kind] : [];

  const choosePlace = (key: string | null) => {
    setPlaceKey(key);
    const next = places.find((p) => p.key === key);
    // Die Funktion der neuen Stelle: die bisherige, wenn sie passt, sonst
    // die zweite (Helfer), damit niemand aus Versehen Leitung wird.
    const options = next ? FUNCTIONS_OF[next.kind] : [];
    const kept = fn && options.includes(fn) ? fn : (options[1] ?? null);
    setFn(kept);
    setStrength(kept ? DEFAULT_STRENGTH[kept] : null);
  };

  return (
    <Modal opened onClose={onClose} title={`${person.displayName} einteilen`}>
      <Stack gap="sm">
        <ErrorAlert
          error={action.error}
          onClose={() => action.setError(null)}
        />
        <Select
          label="Stelle"
          searchable
          data={places.map((p) => ({ value: p.key, label: p.label }))}
          value={placeKey}
          onChange={choosePlace}
        />
        {place && (
          <SegmentedControl
            aria-label="Funktion"
            data={functions.map((f) => ({
              value: f,
              label: functionLabel(f, { trupp: place.trupp }),
            }))}
            value={fn ?? ""}
            onChange={(value) => {
              const f = value as AssignmentFunction;
              setFn(f);
              setStrength(DEFAULT_STRENGTH[f]);
            }}
          />
        )}
        {fn && (
          <Group gap="xs">
            <Text size="sm">Stärke</Text>
            <SegmentedControl
              aria-label="Stärke"
              size="xs"
              data={[...STRENGTHS]}
              value={strength ?? DEFAULT_STRENGTH[fn]}
              onChange={(value) => setStrength(value as Strength)}
            />
          </Group>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            disabled={!place || !fn}
            loading={action.busy}
            onClick={async () => {
              if (!place || !fn) return;
              const result = await action.run(() =>
                onAssign({
                  userId: person.userId,
                  target: place.target,
                  function: fn,
                  strength: strength ?? DEFAULT_STRENGTH[fn],
                }),
              );
              if (result && !result.error) onClose();
            }}
          >
            Einteilen
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/**
 * Die Geräte des Rahmeneinsatzes (Spezifikation 24, Etappe 3): Wer
 * einteilt, teilt hier auch Fernseher und Tablets zu; eine zugeteilte
 * Anzeige zeigt das Dashboard dieses Rahmeneinsatzes, ein UHS-Tablet arbeitet
 * in seiner UHS, ein BR-Tablet in seinem Bereitstellungsraum.
 */
function DevicesCard({
  devices,
  stations,
  readOnly,
}: {
  devices: DevicesView;
  stations: { id: string; name: string; kind: "uhs" | "bereitstellungsraum" }[];
  readOnly: boolean;
}) {
  const action = useActionRunner();
  const [choice, setChoice] = useState<string | null>(null);
  const [picked, setStation] = useState<string | null>(null);
  const chosen = devices.available.find((d) => d.userId === choice);
  const placeKind = chosen && chosen.kind !== "anzeige" ? chosen.kind : null;
  const places = stations.filter((s) => s.kind === placeKind);
  // Gibt es nur eine passende Stelle, ist sie gemeint.
  const station =
    (picked && places.some((s) => s.id === picked) ? picked : null) ??
    (places.length === 1 ? places[0].id : null);
  const needsStation = placeKind !== null;
  return (
    <Card withBorder padding="sm" aria-label="Geräte">
      <Title order={5} mb="xs">
        Geräte
      </Title>
      <Stack gap="xs">
        <ErrorAlert
          error={action.error}
          onClose={() => action.setError(null)}
        />
        {devices.allocated.map((d) => (
          <Group key={d.userId} justify="space-between" wrap="nowrap" gap="xs">
            <Stack gap={0} style={{ minWidth: 0 }}>
              <Text size="sm" style={{ overflowWrap: "anywhere" }}>
                {d.name}
              </Text>
              <Text size="xs" c="dimmed">
                {d.kind === "anzeige"
                  ? "zeigt das Dashboard"
                  : `${d.kind === "uhs" ? "UHS-Tablet" : "BR-Tablet"} in ${d.stationName}`}
              </Text>
            </Stack>
            {!readOnly && (
              <Button
                size="compact-xs"
                variant="subtle"
                color="gray"
                disabled={action.busy}
                onClick={() => action.run(() => devices.onEnd(d.userId))}
              >
                Zuteilung beenden
              </Button>
            )}
          </Group>
        ))}
        {devices.allocated.length === 0 && (
          <Text size="xs" c="dimmed">
            Kein Gerät zugeteilt
          </Text>
        )}
        {!readOnly && devices.available.length > 0 && (
          <Stack gap="xs">
            <Select
              size="xs"
              label="Gerät zuteilen"
              placeholder="Gerät wählen"
              data={devices.available.map((d) => ({
                value: d.userId,
                label: d.elsewhere ? `${d.name} (bei ${d.elsewhere})` : d.name,
              }))}
              value={choice}
              onChange={setChoice}
            />
            {needsStation && (
              <Select
                size="xs"
                label={
                  placeKind === "uhs"
                    ? "In welche UHS?"
                    : "In welchen Bereitstellungsraum?"
                }
                placeholder={
                  places.length
                    ? "Stelle wählen"
                    : placeKind === "uhs"
                      ? "Keine UHS angelegt"
                      : "Kein Bereitstellungsraum angelegt"
                }
                data={places.map((s) => ({ value: s.id, label: s.name }))}
                value={station}
                onChange={setStation}
              />
            )}
            <Button
              size="xs"
              w="fit-content"
              disabled={!choice || (needsStation && !station) || action.busy}
              onClick={async () => {
                const id = choice;
                if (!id) return;
                const result = await action.run(() =>
                  needsStation && station
                    ? devices.onAllocate(id, station)
                    : devices.onAllocate(id),
                );
                if (result && !result.error) {
                  setChoice(null);
                  setStation(null);
                }
              }}
            >
              Zuteilen
            </Button>
          </Stack>
        )}
      </Stack>
    </Card>
  );
}
