"use client";

import {
  Anchor,
  Autocomplete,
  Badge,
  Button,
  Collapse,
  Container,
  Group,
  Modal,
  NumberInput,
  Paper,
  Radio,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import { IconChevronDown, IconChevronRight } from "@tabler/icons-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import { incidentLabel, reportedAtFromTime } from "@/incidents/incident";
import { ShortHelp } from "@/map/ShortHelp";
import {
  type LiveConnection,
  useFrameOperationEvents,
} from "@/map/useFrameOperationEvents";
import type { Crew } from "@/masterdata/master-data";
import { StrengthFigures } from "@/strength/StrengthFigures";
import { berlinTimeOfDay } from "@/strength/strength";

/** Ein Aufenthalt, wie die Raumansicht ihn zeigt; Zeiten als ISO-Text. */
export interface StayView {
  id: string;
  callSign: string;
  vehicleType: string;
  organizationalUnitName: string | null;
  crew: Crew;
  foreign: boolean;
  arrivedAt: string;
  contactName: string | null;
  contactPhone: string | null;
  note: string | null;
  departedAt: string | null;
  departure: string | null;
}

/** Ein Fahrzeug der Stammdaten, das die Annahme vorschlägt. */
export interface KnownVehicle {
  callSign: string;
  vehicleType: string;
  organizationalUnitName: string | null;
  crew: Crew;
}

export interface ArrivalValues {
  callSign: string;
  vehicleType: string;
  organizationalUnitName: string | null;
  crew: Crew;
  arrivedAt: string | null;
  contactName: string | null;
  contactPhone: string | null;
  note: string | null;
}

export type DepartureValues =
  | { kind: "einsatz"; incidentId: string }
  | { kind: "raum"; stationId: string }
  | { kind: "entlassen" }
  | { kind: "sonstiges"; note: string };

export interface StagingRoomViewProps {
  frameOperationId: string;
  frameOperationName: string;
  room: { id: string; name: string };
  /** Abgeschlossen: nur ansehen. */
  readOnly: boolean;
  stays: StayView[];
  /** Die offenen Einsätze als Ziel eines Abgangs. */
  incidents: { id: string; number: number; title: string }[];
  otherRooms: { id: string; name: string }[];
  vehicleTypes: string[];
  knownVehicles: KnownVehicle[];
  organizationalUnitNames: string[];
  onAccept: (arrival: ArrivalValues) => Promise<ActionResult>;
  onDepart: (
    stayId: string,
    departure: DepartureValues,
    departedAt: string | null,
  ) => Promise<ActionResult>;
  /** Für Tests austauschbar. */
  eventsHook?: (url: string, onChanged: () => void) => LiveConnection;
  /**
   * Als Raumgerät angemeldet (Raumkonto): kein Weg aus dem Raum, Live-Strom
   * unter /raum.
   */
  device?: { label: string };
}

const NO_CREW: Crew = { leaders: 0, subLeaders: 0, crew: 0 };

/** Die Zeit jetzt, jede halbe Minute neu, für die Verweildauer. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** „25 min“, „1 h 05 min“. */
function duration(fromIso: string, to: number): string {
  const minutes = Math.max(
    0,
    Math.floor((to - new Date(fromIso).getTime()) / 60_000),
  );
  if (minutes < 60) return `${minutes} min`;
  const rest = String(minutes % 60).padStart(2, "0");
  return `${Math.floor(minutes / 60)} h ${rest} min`;
}

const sum = (stays: StayView[]): Crew =>
  stays.reduce(
    (total, s) => ({
      leaders: total.leaders + s.crew.leaders,
      subLeaders: total.subLeaders + s.crew.subLeaders,
      crew: total.crew + s.crew.crew,
    }),
    NO_CREW,
  );

/**
 * Die Ansicht eines Bereitstellungsraums (Spezifikation 19): ohne Karte, für
 * Smartphone und Tablet. Oben die Annahme, darunter die Fahrzeuge im Raum
 * mit Abgang, darunter eingeklappt die abgerückten.
 */
export function StagingRoomView(props: StagingRoomViewProps) {
  const router = useRouter();
  const eventsHook = props.eventsHook ?? useFrameOperationEvents;
  eventsHook(
    props.device
      ? "/raum/events"
      : `/rahmeneinsaetze/${props.frameOperationId}/events`,
    () => router.refresh(),
  );

  return (
    <Container size="sm" px="sm" py="md">
      <Stack gap="md">
        <Stack gap={2}>
          {props.device ? (
            <Text size="sm" c="dimmed">
              {props.device.label}
            </Text>
          ) : (
            <Anchor
              component={Link}
              href={`/rahmeneinsaetze/${props.frameOperationId}`}
              size="sm"
            >
              ← {props.frameOperationName}
            </Anchor>
          )}
          <Group justify="space-between" wrap="nowrap" gap="xs">
            <Title order={1} size="h2">
              {props.room.name}
            </Title>
            <ShortHelp topics={["room"]} current="room" />
          </Group>
          <RoomSummary stays={props.stays} />
        </Stack>
        <StagingRoom {...props} />
      </Stack>
    </Container>
  );
}

/** „2 Fahrzeuge im Raum · 1/2/8/11“. */
export function RoomSummary({ stays }: { stays: StayView[] }) {
  const inRoom = stays.filter((s) => !s.departedAt);
  return (
    <Text size="sm" c="dimmed">
      {inRoom.length === 1
        ? "1 Fahrzeug im Raum"
        : `${inRoom.length} Fahrzeuge im Raum`}
      {" · "}
      <StrengthFigures counts={sum(inRoom)} />
    </Text>
  );
}

/** Was eine Raumansicht ohne Seitenrahmen braucht; auch für den Reiter „Bereitstellung“. */
export type StagingRoomProps = Omit<
  StagingRoomViewProps,
  "frameOperationId" | "frameOperationName" | "eventsHook" | "device"
> & {
  /** Die Annahme erst auf Knopfdruck, wie im Reiter des Hauptfensters. */
  arrivalFolded?: boolean;
};

/**
 * Annahme, Fahrzeuge im Raum mit Abgang und die abgerückten eines
 * Bereitstellungsraums.
 */
export function StagingRoom(props: StagingRoomProps) {
  const now = useNow();
  const inRoom = props.stays.filter((s) => !s.departedAt);
  const departed = props.stays.filter((s) => s.departedAt).toReversed();
  const [showDeparted, setShowDeparted] = useState(false);
  const [leaving, setLeaving] = useState<StayView | null>(null);
  const [accepting, setAccepting] = useState(!props.arrivalFolded);

  return (
    <>
      <Stack gap="md">
        {!props.readOnly &&
          (accepting ? (
            <ArrivalForm
              {...props}
              onCancel={
                props.arrivalFolded ? () => setAccepting(false) : undefined
              }
            />
          ) : (
            <Button
              variant="default"
              w="fit-content"
              onClick={() => setAccepting(true)}
            >
              Fahrzeug annehmen
            </Button>
          ))}

        <Stack gap="xs" component="section" aria-label="Im Raum">
          <Title order={2} size="h4">
            Im Raum ({inRoom.length})
          </Title>
          {inRoom.length === 0 ? (
            <Text c="dimmed" size="sm">
              Kein Fahrzeug im Raum.
            </Text>
          ) : (
            <Stack
              gap="xs"
              component="ul"
              p={0}
              m={0}
              style={{ listStyle: "none" }}
            >
              {inRoom.map((stay) => (
                <Paper
                  key={stay.id}
                  withBorder
                  p="sm"
                  component="li"
                  aria-label={stay.callSign}
                >
                  <Group
                    justify="space-between"
                    wrap="nowrap"
                    align="flex-start"
                  >
                    <Stack gap={2} miw={0}>
                      <Group gap="xs">
                        <Text fw={700}>{stay.callSign}</Text>
                        {stay.foreign && (
                          <Badge size="xs" variant="light" color="gray">
                            Fremdfahrzeug
                          </Badge>
                        )}
                      </Group>
                      <Text size="sm">
                        {[stay.vehicleType, stay.organizationalUnitName]
                          .filter(Boolean)
                          .join(" · ")}
                        {" · "}
                        <StrengthFigures counts={stay.crew} />
                      </Text>
                      <Text size="sm" c="dimmed">
                        eingetroffen {berlinTimeOfDay(stay.arrivedAt)}, seit{" "}
                        {duration(stay.arrivedAt, now)}
                      </Text>
                      {(stay.contactName || stay.contactPhone) && (
                        <Text size="sm">
                          {stay.contactName}
                          {stay.contactName && stay.contactPhone && " · "}
                          {stay.contactPhone && (
                            <Anchor
                              href={`tel:${stay.contactPhone.replace(/[^\d+]/g, "")}`}
                            >
                              {stay.contactPhone}
                            </Anchor>
                          )}
                        </Text>
                      )}
                      {stay.note && <Text size="sm">{stay.note}</Text>}
                    </Stack>
                    {!props.readOnly && (
                      <Button
                        variant="default"
                        style={{ flexShrink: 0 }}
                        aria-label={`Abgang ${stay.callSign}`}
                        onClick={() => setLeaving(stay)}
                      >
                        Abgang
                      </Button>
                    )}
                  </Group>
                </Paper>
              ))}
            </Stack>
          )}
        </Stack>

        {departed.length > 0 && (
          <Stack gap="xs">
            <Button
              variant="subtle"
              justify="flex-start"
              px={0}
              leftSection={
                showDeparted ? (
                  <IconChevronDown size={16} />
                ) : (
                  <IconChevronRight size={16} />
                )
              }
              onClick={() => setShowDeparted((shown) => !shown)}
            >
              Abgerückt ({departed.length})
            </Button>
            <Collapse expanded={showDeparted}>
              <Stack gap={4}>
                {departed.map((stay) => (
                  <Text key={stay.id} size="sm">
                    <Text span fw={600}>
                      {stay.callSign}
                    </Text>{" "}
                    {berlinTimeOfDay(stay.arrivedAt)}–
                    {berlinTimeOfDay(stay.departedAt as string)},{" "}
                    {stay.departure}
                  </Text>
                ))}
              </Stack>
            </Collapse>
          </Stack>
        )}
      </Stack>

      <Modal
        opened={leaving !== null}
        onClose={() => setLeaving(null)}
        title={leaving ? `Abgang ${leaving.callSign}` : ""}
      >
        {leaving && (
          <DepartureForm
            {...props}
            stay={leaving}
            onDone={() => setLeaving(null)}
          />
        )}
      </Modal>
    </>
  );
}

function ArrivalForm(props: StagingRoomProps & { onCancel?: () => void }) {
  const [callSign, setCallSign] = useState("");
  const [vehicleType, setVehicleType] = useState("");
  const [unit, setUnit] = useState("");
  const [crew, setCrew] = useState<Crew>(NO_CREW);
  const [more, setMore] = useState(false);
  const [time, setTime] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [note, setNote] = useState("");
  const submit = useActionRunner();
  const known = props.knownVehicles.find(
    (v) => v.callSign.toLowerCase() === callSign.trim().toLowerCase(),
  );

  const pick = (value: string) => {
    setCallSign(value);
    const vehicle = props.knownVehicles.find((v) => v.callSign === value);
    if (!vehicle) return;
    setVehicleType(vehicle.vehicleType);
    setUnit(vehicle.organizationalUnitName ?? "");
    setCrew(vehicle.crew);
  };
  const reset = () => {
    setCallSign("");
    setVehicleType("");
    setUnit("");
    setCrew(NO_CREW);
    setTime("");
    setContactName("");
    setContactPhone("");
    setNote("");
    setMore(false);
  };
  const orNull = (text: string) => text.trim() || null;

  return (
    <Paper withBorder p="sm" component="section" aria-label="Fahrzeug annehmen">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const result = await submit.run(() =>
            props.onAccept({
              callSign: callSign.trim(),
              vehicleType: vehicleType.trim(),
              organizationalUnitName: orNull(unit),
              crew,
              arrivedAt: reportedAtFromTime(time, new Date()),
              contactName: orNull(contactName),
              contactPhone: orNull(contactPhone),
              note: orNull(note),
            }),
          );
          if (result && !result.error) reset();
        }}
      >
        <Stack gap="sm">
          <Title order={2} size="h4">
            Fahrzeug annehmen
          </Title>
          <Autocomplete
            label="Funkrufname"
            size="md"
            value={callSign}
            onChange={setCallSign}
            onOptionSubmit={pick}
            data={props.knownVehicles.map((v) => v.callSign)}
            description={known ? "Aus den Stammdaten" : undefined}
            comboboxProps={{ withinPortal: false }}
          />
          <Autocomplete
            label="Fahrzeugart"
            size="md"
            value={vehicleType}
            onChange={setVehicleType}
            data={props.vehicleTypes}
            comboboxProps={{ withinPortal: false }}
          />
          <Group grow gap="xs">
            {(
              [
                ["leaders", "F"],
                ["subLeaders", "UF"],
                ["crew", "E"],
              ] as const
            ).map(([key, label]) => (
              <NumberInput
                key={key}
                label={label}
                size="md"
                min={0}
                max={99}
                allowDecimal={false}
                allowNegative={false}
                value={crew[key]}
                onChange={(value) =>
                  setCrew((before) => ({
                    ...before,
                    [key]: typeof value === "number" ? value : 0,
                  }))
                }
              />
            ))}
          </Group>
          <Button
            variant="subtle"
            justify="flex-start"
            px={0}
            leftSection={
              more ? (
                <IconChevronDown size={16} />
              ) : (
                <IconChevronRight size={16} />
              )
            }
            onClick={() => setMore((shown) => !shown)}
          >
            Weitere Angaben
          </Button>
          <Collapse expanded={more}>
            <Stack gap="sm">
              <Autocomplete
                label="Gliederung"
                value={unit}
                onChange={setUnit}
                data={props.organizationalUnitNames}
                comboboxProps={{ withinPortal: false }}
              />
              <TextInput
                label="Eintreffen"
                description="Leer: jetzt"
                type="time"
                value={time}
                onChange={(e) => setTime(e.currentTarget.value)}
              />
              <TextInput
                label="Fahrzeugführer / Ansprechpartner"
                value={contactName}
                onChange={(e) => setContactName(e.currentTarget.value)}
              />
              <TextInput
                label="Telefon"
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.currentTarget.value)}
              />
              <Textarea
                label="Bemerkung"
                autosize
                minRows={2}
                value={note}
                onChange={(e) => setNote(e.currentTarget.value)}
              />
            </Stack>
          </Collapse>
          <ErrorAlert
            error={submit.error}
            onClose={() => submit.setError(null)}
          />
          <Group gap="xs" grow>
            <Button type="submit" size="md" loading={submit.busy}>
              Annehmen
            </Button>
            {props.onCancel && (
              <Button size="md" variant="default" onClick={props.onCancel}>
                Schließen
              </Button>
            )}
          </Group>
        </Stack>
      </form>
    </Paper>
  );
}

function DepartureForm(
  props: StagingRoomProps & { stay: StayView; onDone: () => void },
) {
  const [kind, setKind] = useState<DepartureValues["kind"]>(
    props.incidents.length > 0 ? "einsatz" : "entlassen",
  );
  const [incidentId, setIncidentId] = useState<string | null>(null);
  const [stationId, setStationId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [time, setTime] = useState("");
  const submit = useActionRunner();

  const departure = (): DepartureValues | null => {
    switch (kind) {
      case "einsatz":
        return incidentId ? { kind, incidentId } : null;
      case "raum":
        return stationId ? { kind, stationId } : null;
      case "entlassen":
        return { kind };
      case "sonstiges":
        return { kind, note };
    }
  };

  return (
    <Stack gap="sm">
      <Radio.Group
        label="Wohin?"
        value={kind}
        onChange={(value) => setKind(value as DepartureValues["kind"])}
      >
        <Stack gap="xs" mt="xs">
          {props.incidents.length > 0 && (
            <Radio value="einsatz" label="An Einsatz" />
          )}
          {props.otherRooms.length > 0 && (
            <Radio value="raum" label="In anderen Bereitstellungsraum" />
          )}
          <Radio value="entlassen" label="Entlassen" />
          <Radio value="sonstiges" label="Sonstiges" />
        </Stack>
      </Radio.Group>
      {kind === "einsatz" && (
        <Select
          label="Einsatz"
          data={props.incidents.map((i) => ({
            value: i.id,
            label: `${incidentLabel(i.number)} ${i.title}`,
          }))}
          value={incidentId}
          onChange={setIncidentId}
          searchable
          comboboxProps={{ withinPortal: false }}
        />
      )}
      {kind === "raum" && (
        <Select
          label="Bereitstellungsraum"
          data={props.otherRooms.map((r) => ({ value: r.id, label: r.name }))}
          value={stationId}
          onChange={setStationId}
          comboboxProps={{ withinPortal: false }}
        />
      )}
      {kind === "entlassen" && (
        <Text size="sm" c="dimmed">
          Das Fahrzeug wird aus dem Rahmeneinsatz herausgelöst.
        </Text>
      )}
      {kind === "sonstiges" && (
        <TextInput
          label="Ziel"
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
      )}
      <TextInput
        label="Uhrzeit"
        description="Leer: jetzt"
        type="time"
        value={time}
        onChange={(e) => setTime(e.currentTarget.value)}
      />
      <ErrorAlert error={submit.error} onClose={() => submit.setError(null)} />
      <Group justify="flex-end">
        <Button
          loading={submit.busy}
          disabled={departure() === null}
          onClick={async () => {
            const chosen = departure();
            if (!chosen) return;
            const result = await submit.run(() =>
              props.onDepart(
                props.stay.id,
                chosen,
                reportedAtFromTime(time, new Date()),
              ),
            );
            if (result && !result.error) props.onDone();
          }}
        >
          Abgang erfassen
        </Button>
      </Group>
    </Stack>
  );
}
