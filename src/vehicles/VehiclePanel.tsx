"use client";

import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  Group,
  Menu,
  Modal,
  NumberInput,
  Paper,
  Select,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { IconDots } from "@tabler/icons-react";
import { type FormEvent, type MouseEvent, useEffect, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { ErrorAlert } from "@/app/ErrorAlert";
import { IconButton } from "@/app/IconButton";
import { useActionRunner } from "@/app/useActionRunner";
import { incidentLabel } from "@/incidents/incident";
import { LiveDot } from "@/map/LiveDot";
import type { LiveState } from "@/map/live-state";
import type { Crew } from "@/masterdata/master-data";
import { StrengthFigures } from "@/strength/StrengthFigures";
import { berlinTimeOfDay, totalPersonsOf } from "@/strength/strength";
import type { Total } from "@/strength/total";
import {
  ForeignVehicleForm,
  type ForeignVehicleValues,
} from "./ForeignVehicleForm";
import {
  FMS_STATES,
  type FmsStatus,
  fmsStatusColor,
  fmsStatusText,
  isFmsStatus,
  isSpeechRequest,
  SPEECH_REQUESTS,
  speechRequestColor,
  speechRequestText,
} from "./fms";
import { vehicleTotals } from "./totals";
import { useVehicleDrop, vehicleDragProps } from "./vehicle-drag";
import "./vehicle-panel.css";

/** Ein eingesetztes Fahrzeug, wie die Übersicht es zeigt. */
export interface VehicleView {
  id: string;
  callSign: string;
  vehicleType: string;
  organizationalUnitName: string | null;
  crew: Crew;
  status: number;
  /** ISO-Zeitpunkt der letzten Statusänderung. */
  statusChangedAt: string;
  speechRequest: number | null;
  mapSymbolId: string | null;
  /** Der Einsatz, dem es zugewiesen ist; ohne ist es im Pool. */
  incidentId?: string | null;
  /** Der Live-Punkt des verknüpften Kartenzeichens; ohne eines grau. */
  live?: LiveState;
  /** Steht in einem Bereitstellungsraum (Spezifikation 19): dessen Name. */
  stagingRoomName?: string | null;
  /** Ein Fremdfahrzeug, ohne Eintrag in den Stammdaten. */
  foreign?: boolean;
  /** Wer darauf eingeteilt ist, je eine Zeile (Spezifikation 24). */
  people?: string[];
  /** Die Besatzung ist von Hand gesetzt und folgt nicht der Einteilung. */
  crewByHand?: boolean;
}

/** „Fremdfahrzeug einsetzen“: Vorschläge fürs Formular und die Action. */
export interface ForeignDeploy {
  vehicleTypes: string[];
  organizationalUnitNames: string[];
  onDeploy: (values: ForeignVehicleValues) => Promise<ActionResult>;
}

/** Ein offener Einsatz, zur Wahl für die Zuweisung. */
export interface IncidentChoice {
  id: string;
  number: number;
  title: string;
  /** Sein Abschnitt, falls einer; steht neben „E 3“. */
  sectionName?: string | null;
}

/** Ein Fahrzeug der Stammdaten, das sich einsetzen lässt. */
export interface DeployableVehicleView {
  id: string;
  callSign: string;
  vehicleType: string;
  organizationalUnitName: string | null;
  /** Andere offene Rahmeneinsätze, in denen es schon eingesetzt ist. */
  deployedIn: string[];
  /** Hier nicht einsetzbar: Es steckt in einem anderen laufenden Rahmeneinsatz. */
  blocked: boolean;
}

/** Ein Kartenzeichen des Rahmeneinsatzes, zur Wahl für die Verknüpfung. */
export interface SymbolChoice {
  id: string;
  label: string;
}

export interface VehiclePanelProps {
  vehicles: VehicleView[];
  /** Einsetzbare Fahrzeuge; `null`, wer nicht einsetzen darf. */
  deployable: DeployableVehicleView[] | null;
  /** Einsetzen und Herauslösen nur Führung und Admin. */
  canLead: boolean;
  /** Ein abgeschlossener Rahmeneinsatz ändert sich nicht mehr. */
  readOnly: boolean;
  symbols: SymbolChoice[];
  /** Die Summe der Stärkemeldungen, getrennt neben der der Fahrzeuge. */
  stationsTotal: Total;
  onDeploy: (vehicleId: string) => Promise<ActionResult>;
  /** Fremdfahrzeug einsetzen; fehlt, wer nicht einsetzen darf. */
  foreign?: ForeignDeploy | null;
  onRelease: (id: string) => Promise<ActionResult>;
  onSetStatus: (id: string, status: number) => Promise<ActionResult>;
  onRequestSpeech: (id: string, request: number) => Promise<ActionResult>;
  onAcknowledgeSpeech: (id: string) => Promise<ActionResult>;
  onSetCrew: (id: string, crew: Crew) => Promise<ActionResult>;
  onLinkSymbol: (
    id: string,
    mapSymbolId: string | null,
  ) => Promise<ActionResult>;
  onCreateSymbol: (id: string) => Promise<ActionResult>;
  /** Die offenen Einsätze des Rahmeneinsatzes. */
  incidents: IncidentChoice[];
  onAssignIncident: (id: string, incidentId: string) => Promise<ActionResult>;
  onReturnToPool: (id: string) => Promise<ActionResult>;
  /**
   * Im Einzeleinsatz: „Fahrzeug hinzufügen“ setzt ein und weist dem Einsatz
   * zu, „Entfernen“ holt zurück und löst heraus; kein Zuweisen, kein Pool.
   */
  singleIncident?: boolean;
  /**
   * Als Fahrzeugdisposition im Raster des Hauptfensters (Spezifikation 18):
   * oben die Fahrzeuge des gewählten Einsatzes, darunter der Rahmeneinsatz;
   * Ziehen und Ablegen dazwischen weist zu, disponiert um oder gibt zurück
   * in den Pool.
   */
  dispatch?: { incident: IncidentChoice | null };
}

type EditKind = "crew" | "symbol" | "incident";
type Editing = { id: string; what: EditKind } | null;

/**
 * Die Fahrzeug- und Kräfteübersicht eines Rahmeneinsatzes: Summen je Status neben
 * der Summe der Stärkemeldungen, darunter die eingesetzten Fahrzeuge mit
 * Status, Sprechwunsch, Besatzung und Kartenzeichen.
 */
export function VehiclePanel(props: VehiclePanelProps) {
  const { vehicles, canLead, readOnly } = props;
  const action = useActionRunner();
  const [filter, setFilter] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [releasing, setReleasing] = useState<VehicleView | null>(null);
  // Markierte Fahrzeuge, deren Stärke unten steht; ohne: alle.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const choose = (id: string) =>
    setChosen((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const run = (call: () => Promise<ActionResult>, done?: () => void) =>
    action.run(call).then((result) => {
      if (result && !result.error) done?.();
    });

  // Hat kein Fahrzeug mehr den gefilterten Status, gilt wieder „Alle“.
  const filterApplies =
    filter !== null && vehicles.some((v) => String(v.status) === filter);
  useEffect(() => {
    if (filter !== null && !filterApplies) setFilter(null);
  }, [filter, filterApplies]);
  const shown = filterApplies
    ? vehicles.filter((v) => String(v.status) === filter)
    : vehicles;
  const linkedSymbols = new Map(
    vehicles.flatMap((v) => (v.mapSymbolId ? [[v.mapSymbolId, v.id]] : [])),
  );
  const { dispatch } = props;
  // Ziehen nur in der Disposition eines laufenden Rahmeneinsatzes.
  const dragging = dispatch !== undefined && !readOnly;
  const currentId = dispatch?.incident?.id;
  const inCurrent = shown.filter(
    (v) => currentId !== undefined && v.incidentId === currentId,
  );
  // Darunter erst der Pool, dann die Fahrzeuge anderer Einsätze.
  const rest = shown
    .filter((v) => currentId === undefined || v.incidentId !== currentId)
    .sort((a, b) => Number(!!a.incidentId) - Number(!!b.incidentId));
  const list = (items: VehicleView[]) => (
    <Stack gap="xs" component="ul" p={0} m={0} style={{ listStyle: "none" }}>
      {items.map((vehicle) => (
        <VehicleRow
          key={vehicle.id}
          vehicle={vehicle}
          canLead={canLead}
          readOnly={readOnly}
          busy={action.busy}
          symbolLabel={
            props.symbols.find((s) => s.id === vehicle.mapSymbolId)?.label ??
            null
          }
          editing={editing?.id === vehicle.id ? editing.what : null}
          freeSymbols={props.symbols.filter((s) => !linkedSymbols.has(s.id))}
          onEdit={(what) => setEditing(what ? { id: vehicle.id, what } : null)}
          onSetStatus={(status) =>
            run(() => props.onSetStatus(vehicle.id, status))
          }
          onRequestSpeech={(request) =>
            run(() => props.onRequestSpeech(vehicle.id, request))
          }
          onAcknowledgeSpeech={() =>
            run(() => props.onAcknowledgeSpeech(vehicle.id))
          }
          onSetCrew={(crew) =>
            run(
              () => props.onSetCrew(vehicle.id, crew),
              () => setEditing(null),
            )
          }
          onLinkSymbol={(mapSymbolId) =>
            run(
              () => props.onLinkSymbol(vehicle.id, mapSymbolId),
              () => setEditing(null),
            )
          }
          onCreateSymbol={() => run(() => props.onCreateSymbol(vehicle.id))}
          incidents={props.incidents}
          onAssignIncident={(incidentId) =>
            run(
              () => props.onAssignIncident(vehicle.id, incidentId),
              () => setEditing(null),
            )
          }
          onReturnToPool={() => run(() => props.onReturnToPool(vehicle.id))}
          onRelease={() => setReleasing(vehicle)}
          single={props.singleIncident ?? false}
          chosen={chosen.has(vehicle.id)}
          onChoose={() => choose(vehicle.id)}
          draggable={dragging}
          elsewhere={
            dispatch !== undefined &&
            !!vehicle.incidentId &&
            vehicle.incidentId !== dispatch.incident?.id
          }
        />
      ))}
    </Stack>
  );

  return (
    // Lange Wörter umbrechen statt waagerecht zu scrollen (360 px).
    <Stack style={{ overflowWrap: "break-word" }}>
      <ErrorAlert error={action.error} onClose={() => action.setError(null)} />
      <Sums vehicles={vehicles} stationsTotal={props.stationsTotal} />

      {canLead && !readOnly && props.deployable && (
        <DeployForm
          single={props.singleIncident ?? false}
          deployable={props.deployable}
          foreign={props.foreign ?? null}
          busy={action.busy}
          onDeploy={(vehicleId, done) =>
            run(() => props.onDeploy(vehicleId), done)
          }
        />
      )}

      {vehicles.length === 0 ? (
        <Text c="dimmed" size="sm">
          {canLead && !readOnly && props.deployable
            ? `Noch kein Fahrzeug eingesetzt. Mit „${
                props.singleIncident
                  ? "Fahrzeug hinzufügen"
                  : "Fahrzeug einsetzen"
              }“ eines aus den Stammdaten einsetzen${
                props.foreign
                  ? `, mit „${
                      props.singleIncident
                        ? "Fremdfahrzeug hinzufügen"
                        : "Fremdfahrzeug einsetzen"
                    }“ eines anderer Einheiten nur für diesen Einsatz`
                  : ""
              }.`
            : "Noch kein Fahrzeug eingesetzt."}
        </Text>
      ) : (
        <>
          <Select
            label="Status filtern"
            placeholder="Alle"
            clearable
            data={presentStates(vehicles).map((status) => ({
              value: String(status),
              label: `${status} – ${fmsStatusText(status)}`,
            }))}
            value={filterApplies ? filter : null}
            onChange={setFilter}
          />
          {dispatch ? (
            <>
              <DispatchSection
                label="Aktueller Einsatz"
                heading={
                  dispatch.incident
                    ? `${incidentLabel(dispatch.incident.number)} ${dispatch.incident.title}`
                    : null
                }
                onDrop={
                  dragging && dispatch.incident
                    ? (id) => {
                        const target = dispatch.incident;
                        const vehicle = vehicles.find((v) => v.id === id);
                        if (
                          target &&
                          vehicle &&
                          vehicle.incidentId !== target.id
                        )
                          run(() => props.onAssignIncident(id, target.id));
                      }
                    : null
                }
              >
                {!dispatch.incident ? (
                  <Text c="dimmed" size="sm">
                    Einsatz in der Einsatzleiste wählen.
                  </Text>
                ) : inCurrent.length === 0 ? (
                  <Text c="dimmed" size="sm">
                    Kein Fahrzeug zugewiesen
                    {dragging
                      ? " – aus dem Rahmeneinsatz hierher ziehen."
                      : "."}
                  </Text>
                ) : (
                  list(inCurrent)
                )}
              </DispatchSection>
              <DispatchSection
                label="Rahmeneinsatz"
                heading="Pool und andere Einsätze"
                onDrop={
                  dragging
                    ? (id) => {
                        const vehicle = vehicles.find((v) => v.id === id);
                        if (vehicle?.incidentId)
                          run(() => props.onReturnToPool(id));
                      }
                    : null
                }
              >
                {rest.length === 0 ? (
                  <Text c="dimmed" size="sm">
                    Kein weiteres Fahrzeug.
                  </Text>
                ) : (
                  list(rest)
                )}
              </DispatchSection>
            </>
          ) : (
            list(shown)
          )}
          <ChosenStrength
            vehicles={vehicles}
            chosen={chosen}
            onClear={() => setChosen(new Set())}
          />
        </>
      )}

      <ConfirmationModal
        opened={releasing !== null}
        onClose={() => setReleasing(null)}
        title={
          props.singleIncident ? "Fahrzeug entfernen" : "Fahrzeug herauslösen"
        }
        confirmLabel={props.singleIncident ? "Entfernen" : "Herauslösen"}
        onConfirm={async () => (releasing ? props.onRelease(releasing.id) : {})}
      >
        <Text size="sm">
          {props.singleIncident
            ? `„${releasing?.callSign}“ aus dem Einsatz entfernen? `
            : `„${releasing?.callSign}“ aus dem Rahmeneinsatz herauslösen? `}
          Es steht danach wieder zum Einsetzen bereit; ETB und technisches
          Protokoll halten es fest.
        </Text>
      </ConfirmationModal>
    </Stack>
  );
}

/**
 * Die Stärke unter den Fahrzeugen: die der markierten, ohne Auswahl die aller
 * eingesetzten Fahrzeuge.
 */
function ChosenStrength({
  vehicles,
  chosen,
  onClear,
}: {
  vehicles: VehicleView[];
  chosen: ReadonlySet<string>;
  onClear: () => void;
}) {
  const marked = vehicles.filter((v) => chosen.has(v.id));
  const counted = marked.length > 0 ? marked : vehicles;
  return (
    <Group
      component="section"
      aria-label="Stärke"
      className="chosen-strength"
      gap="xs"
      justify="space-between"
      wrap="nowrap"
    >
      <Text size="sm" c="dimmed">
        {marked.length > 0
          ? `${marked.length} ausgewählt`
          : vehicles.length === 1
            ? "1 Fahrzeug"
            : `Alle ${vehicles.length} Fahrzeuge`}
        : <StrengthFigures counts={vehicleTotals(counted).total.crew} />
      </Text>
      {marked.length > 0 && (
        <Button size="compact-xs" variant="subtle" onClick={onClear}>
          Auswahl aufheben
        </Button>
      )}
    </Group>
  );
}

/** Ein Teil der Disposition, in den sich Fahrzeuge ziehen lassen. */
function DispatchSection({
  label,
  heading,
  onDrop,
  children,
}: {
  label: string;
  heading: string | null;
  onDrop: ((vehicleId: string) => void) | null;
  children: React.ReactNode;
}) {
  const drop = useVehicleDrop(onDrop);
  return (
    <Paper
      withBorder
      p="xs"
      component="section"
      aria-label={label}
      className="dispatch-section"
      data-drop-over={drop.over ? "" : undefined}
      {...drop.props}
    >
      <Stack gap="xs">
        <Text size="sm" fw={600} c="dimmed">
          {label}
          {heading && (
            <Text span size="sm" fw={600} c="var(--mantine-color-text)">
              {": "}
              {heading}
            </Text>
          )}
        </Text>
        {children}
      </Stack>
    </Paper>
  );
}

const presentStates = (vehicles: VehicleView[]): FmsStatus[] =>
  FMS_STATES.filter((status) => vehicles.some((v) => v.status === status));

/** Fahrzeuge je Status und gesamt, daneben die Stellen. */
function Sums({
  vehicles,
  stationsTotal,
}: {
  vehicles: VehicleView[];
  stationsTotal: Total;
}) {
  const totals = vehicleTotals(vehicles);
  return (
    <Paper withBorder p="xs" component="section" aria-label="Summen">
      <Stack gap={6}>
        {totals.byStatus.length > 0 && (
          <Group
            gap="xs"
            component="ul"
            p={0}
            m={0}
            style={{ listStyle: "none" }}
          >
            {totals.byStatus.map((row) => (
              <StatusTile
                key={row.status}
                status={row.status}
                count={row.vehicles}
              />
            ))}
          </Group>
        )}
        <Group gap="md" wrap="wrap">
          <Text size="sm" fw={600} style={{ whiteSpace: "nowrap" }}>
            Fahrzeuge: {totals.total.vehicles}
          </Text>
          {/* Die Stellen nur, wenn welche gemeldet sind; getrennt, nie addiert. */}
          {stationsTotal.stationCount > 0 && (
            <Text size="sm" c="dimmed" style={{ whiteSpace: "nowrap" }}>
              Stellen: {stationsTotal.stationCount} (
              <StrengthFigures counts={stationsTotal} />, +
              {stationsTotal.additionalPersonnel} zusätzlich,{" "}
              {totalPersonsOf(stationsTotal)} Personen)
            </Text>
          )}
        </Group>
      </Stack>
    </Paper>
  );
}

/** Eine Kachel: farbige Status-Ziffer und die Zahl der Fahrzeuge. */
function StatusTile({ status, count }: { status: number; count: number }) {
  const text = statusText(status);
  return (
    <Tooltip label={`${status} – ${text}`}>
      <Group
        component="li"
        gap={4}
        wrap="nowrap"
        aria-label={`Status ${status} – ${text}: ${count === 1 ? "1 Fahrzeug" : `${count} Fahrzeuge`}`}
      >
        <StatusBadge status={status} />
        <Text size="sm" fw={600}>
          {count}
        </Text>
      </Group>
    </Tooltip>
  );
}

const statusText = (status: number) =>
  isFmsStatus(status) ? fmsStatusText(status) : "Unbekannt";

/** Die Status-Ziffer als farbiges Kästchen, ohne Text. */
export function StatusBadge({
  status,
  size = "md",
}: {
  status: number;
  size?: "md" | "lg";
}) {
  return (
    <Badge
      size={size}
      radius="sm"
      color={isFmsStatus(status) ? fmsStatusColor(status) : "gray"}
      variant="filled"
      px={6}
    >
      {status}
    </Badge>
  );
}

function DeployForm({
  deployable,
  foreign,
  busy,
  onDeploy,
  single,
}: {
  single: boolean;
  deployable: DeployableVehicleView[];
  foreign: ForeignDeploy | null;
  busy: boolean;
  onDeploy: (vehicleId: string, done: () => void) => void;
}) {
  const [open, setOpen] = useState(false);
  const [foreignOpen, setForeignOpen] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const foreignLabel = single
    ? "Fremdfahrzeug hinzufügen"
    : "Fremdfahrzeug einsetzen";
  const foreignModal = foreign && (
    <Modal
      opened={foreignOpen}
      onClose={() => setForeignOpen(false)}
      title={foreignLabel}
    >
      <ForeignVehicleForm
        vehicleTypes={foreign.vehicleTypes}
        organizationalUnitNames={foreign.organizationalUnitNames}
        submitLabel={single ? "Hinzufügen" : "Einsetzen"}
        onSubmit={foreign.onDeploy}
        onDone={() => setForeignOpen(false)}
      />
    </Modal>
  );
  if (!open) {
    return (
      <Group gap="xs">
        <Button variant="light" onClick={() => setOpen(true)}>
          {single ? "Fahrzeug hinzufügen" : "Fahrzeug einsetzen"}
        </Button>
        {foreign && (
          <Button variant="subtle" onClick={() => setForeignOpen(true)}>
            {foreignLabel}
          </Button>
        )}
        {foreignModal}
      </Group>
    );
  }
  return (
    <Group align="flex-end" gap="xs" wrap="nowrap">
      <Select
        label="Fahrzeug"
        placeholder={
          deployable.length === 0
            ? "Kein Fahrzeug mehr verfügbar"
            : "Fahrzeug wählen"
        }
        data={deployable.map((v) => ({
          value: v.id,
          label: [
            v.callSign,
            v.vehicleType,
            v.organizationalUnitName,
            v.deployedIn.length > 0 &&
              `eingesetzt in ${v.deployedIn.join(", ")}`,
          ]
            .filter(Boolean)
            .join(" · "),
          // Nur in einem laufenden Rahmeneinsatz zugleich: erst dort herauslösen.
          disabled: v.blocked,
        }))}
        value={chosen}
        onChange={setChosen}
        searchable
        nothingFoundMessage="Kein Fahrzeug gefunden"
        disabled={deployable.length === 0}
        style={{ flex: 1 }}
      />
      <Button
        disabled={!chosen || busy}
        onClick={() =>
          chosen &&
          onDeploy(chosen, () => {
            setChosen(null);
            setOpen(false);
          })
        }
      >
        {single ? "Hinzufügen" : "Einsetzen"}
      </Button>
    </Group>
  );
}

function VehicleRow({
  vehicle,
  canLead,
  readOnly,
  busy,
  symbolLabel,
  editing,
  freeSymbols,
  onEdit,
  onSetStatus,
  onRequestSpeech,
  onAcknowledgeSpeech,
  onSetCrew,
  onLinkSymbol,
  onCreateSymbol,
  incidents,
  onAssignIncident,
  onReturnToPool,
  onRelease,
  single,
  draggable = false,
  elsewhere = false,
  chosen = false,
  onChoose,
}: {
  vehicle: VehicleView;
  canLead: boolean;
  readOnly: boolean;
  busy: boolean;
  symbolLabel: string | null;
  editing: EditKind | null;
  freeSymbols: SymbolChoice[];
  onEdit: (what: EditKind | null) => void;
  onSetStatus: (status: number) => void;
  onRequestSpeech: (request: number) => void;
  onAcknowledgeSpeech: () => void;
  onSetCrew: (crew: Crew) => void;
  onLinkSymbol: (mapSymbolId: string | null) => void;
  onCreateSymbol: () => void;
  incidents: IncidentChoice[];
  onAssignIncident: (incidentId: string) => void;
  onReturnToPool: () => void;
  onRelease: () => void;
  single: boolean;
  /** Lässt sich in der Disposition ziehen. */
  draggable?: boolean;
  /** Gehört zu einem anderen als dem gewählten Einsatz: gedimmt. */
  elsewhere?: boolean;
  /** Für die Stärke unter den Fahrzeugen markiert. */
  chosen?: boolean;
  onChoose?: () => void;
}) {
  const incident = incidents.find((i) => i.id === vehicle.incidentId);
  const speech = isSpeechRequest(vehicle.speechRequest)
    ? vehicle.speechRequest
    : null;
  return (
    <Paper
      withBorder
      p="xs"
      component="li"
      aria-label={vehicle.callSign}
      className="vehicle-row"
      data-elsewhere={elsewhere ? "" : undefined}
      data-chosen={chosen ? "" : undefined}
      {...vehicleDragProps(vehicle.id, draggable)}
      // Strg+Klick (Cmd+Klick am Mac) markiert wie das Häkchen.
      onClick={(e: MouseEvent) => {
        if (onChoose && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          onChoose();
        }
      }}
    >
      <Stack gap={4}>
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <Box style={{ minWidth: 0 }}>
            <Group gap={6} wrap="nowrap" align="center">
              {onChoose && (
                <Checkbox
                  size="xs"
                  aria-label={`${vehicle.callSign} auswählen`}
                  checked={chosen}
                  onChange={onChoose}
                  onClick={(e) => e.stopPropagation()}
                />
              )}
              <Text fw={600}>
                <LiveDot state={vehicle.live ?? "none"} />
                {vehicle.callSign}
                {incident && (
                  <Badge
                    component="span"
                    ml={6}
                    color="red"
                    variant="filled"
                    size="sm"
                  >
                    {incidentLabel(incident.number)}
                    {incident.sectionName && (
                      <>
                        {" · "}
                        <span style={{ textTransform: "none" }}>
                          {incident.sectionName}
                        </span>
                      </>
                    )}
                  </Badge>
                )}
                {vehicle.stagingRoomName && (
                  <Badge
                    component="span"
                    ml={6}
                    color="gray"
                    variant="light"
                    size="sm"
                    style={{ textTransform: "none" }}
                  >
                    im {vehicle.stagingRoomName}
                  </Badge>
                )}
                {vehicle.foreign && (
                  <Badge
                    component="span"
                    ml={6}
                    color="grape"
                    variant="light"
                    size="sm"
                    title="Fremdfahrzeug, nicht in den Stammdaten"
                    style={{ textTransform: "none" }}
                  >
                    Fremd
                  </Badge>
                )}
              </Text>
            </Group>
            <Text size="xs" c="dimmed">
              {[vehicle.vehicleType, vehicle.organizationalUnitName]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </Box>
          <Group gap={4} wrap="nowrap">
            <StatusControl
              status={vehicle.status}
              readOnly={readOnly}
              busy={busy}
              onSetStatus={onSetStatus}
              onRequestSpeech={onRequestSpeech}
            />
            {!readOnly && (
              <Menu position="bottom-end" withinPortal={false}>
                <Menu.Target>
                  <IconButton
                    variant="subtle"
                    label={`Aktionen für ${vehicle.callSign}`}
                  >
                    <IconDots size={18} />
                  </IconButton>
                </Menu.Target>
                <Menu.Dropdown>
                  {!single && (
                    <Menu.Item onClick={() => onEdit("incident")}>
                      Einsatz zuweisen …
                    </Menu.Item>
                  )}
                  {!single && vehicle.incidentId && (
                    <Menu.Item onClick={onReturnToPool}>
                      Zurück in den Pool
                    </Menu.Item>
                  )}
                  <Menu.Item onClick={() => onEdit("crew")}>
                    Besatzung ändern
                  </Menu.Item>
                  {/* Verknüpft: nur lösen, damit kein zweites Kartenzeichen entsteht. */}
                  {vehicle.mapSymbolId ? (
                    <Menu.Item onClick={() => onLinkSymbol(null)}>
                      Verknüpfung lösen
                    </Menu.Item>
                  ) : (
                    <>
                      <Menu.Item onClick={() => onEdit("symbol")}>
                        Mit Kartenzeichen verknüpfen
                      </Menu.Item>
                      <Menu.Item onClick={onCreateSymbol}>
                        Kartenzeichen anlegen
                      </Menu.Item>
                    </>
                  )}
                  {canLead && (
                    <Menu.Item color="red" onClick={onRelease}>
                      {single ? "Entfernen …" : "Herauslösen …"}
                    </Menu.Item>
                  )}
                </Menu.Dropdown>
              </Menu>
            )}
          </Group>
        </Group>

        {speech !== null && (
          <Group gap="xs" wrap="nowrap">
            <Badge color={speechRequestColor(speech)} variant="filled">
              {speech}
            </Badge>
            <Text size="sm">{speechRequestText(speech)}</Text>
            {!readOnly && (
              <Button
                size="compact-xs"
                variant="light"
                disabled={busy}
                aria-label={`Sprechwunsch von ${vehicle.callSign} quittieren`}
                onClick={onAcknowledgeSpeech}
              >
                Quittieren
              </Button>
            )}
          </Group>
        )}

        <Group gap="xs" justify="space-between">
          <Group gap={4}>
            <Text size="sm">
              Besatzung <StrengthFigures counts={vehicle.crew} />
            </Text>
            {vehicle.crewByHand && (
              <Badge size="xs" variant="light" color="orange">
                von Hand
              </Badge>
            )}
          </Group>
          <Text size="xs" c="dimmed">
            seit {berlinTimeOfDay(vehicle.statusChangedAt)}
          </Text>
        </Group>
        {vehicle.people && vehicle.people.length > 0 && (
          <Box aria-label={`Eingeteilt auf ${vehicle.callSign}`}>
            {vehicle.people.map((line) => (
              <Text key={line} size="xs" c="dimmed">
                {line}
              </Text>
            ))}
          </Box>
        )}
        <Text size="xs" c="dimmed">
          {symbolLabel
            ? `Kartenzeichen „${symbolLabel}“`
            : "Kein Kartenzeichen"}
        </Text>

        {editing === "crew" && (
          <CrewForm
            callSign={vehicle.callSign}
            crew={vehicle.crew}
            busy={busy}
            onSave={onSetCrew}
            onCancel={() => onEdit(null)}
          />
        )}
        {editing === "incident" && (
          <IncidentForm
            incidents={incidents.filter((i) => i.id !== vehicle.incidentId)}
            busy={busy}
            onAssign={onAssignIncident}
            onCancel={() => onEdit(null)}
          />
        )}
        {editing === "symbol" && (
          <SymbolForm
            symbols={freeSymbols}
            busy={busy}
            onLink={onLinkSymbol}
            onCancel={() => onEdit(null)}
          />
        )}
      </Stack>
    </Paper>
  );
}

/** Der Status als farbiges Kästchen; per Klick ein anderer oder ein Sprechwunsch. */
export function StatusControl({
  status,
  readOnly,
  busy,
  onSetStatus,
  onRequestSpeech,
}: {
  status: number;
  readOnly: boolean;
  busy: boolean;
  onSetStatus: (status: number) => void;
  onRequestSpeech: (request: number) => void;
}) {
  const text = statusText(status);
  const badge = (
    <Tooltip label={`${status} – ${text}`}>
      <span>
        <StatusBadge status={status} size="lg" />
      </span>
    </Tooltip>
  );
  if (readOnly) return badge;
  return (
    <Menu position="bottom-end" withinPortal={false}>
      <Menu.Target>
        <ActionIcon
          variant="transparent"
          w="auto"
          disabled={busy}
          aria-label={`Status ${status} – ${text}, ändern`}
        >
          {badge}
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>Status</Menu.Label>
        {FMS_STATES.map((s) => (
          <Menu.Item
            key={s}
            disabled={s === status}
            onClick={() => onSetStatus(s)}
          >
            {s} – {fmsStatusText(s)}
          </Menu.Item>
        ))}
        <Menu.Divider />
        <Menu.Label>Hinweis</Menu.Label>
        {SPEECH_REQUESTS.map((r) => (
          <Menu.Item key={r} onClick={() => onRequestSpeech(r)}>
            {r} – {speechRequestText(r)}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}

function CrewForm({
  callSign,
  crew,
  busy,
  onSave,
  onCancel,
}: {
  callSign: string;
  crew: Crew;
  busy: boolean;
  onSave: (crew: Crew) => void;
  onCancel: () => void;
}) {
  // Ein geleertes Feld bleibt leer und gilt als ungültig, statt still 0.
  const [values, setValues] = useState<Record<keyof Crew, number | "">>(crew);
  const [checked, setChecked] = useState(false);
  const invalid = (key: keyof Crew) => checked && values[key] === "";
  const field = (key: keyof Crew, label: string) => (
    <NumberInput
      label={label}
      min={0}
      max={99}
      allowDecimal={false}
      allowNegative={false}
      value={values[key]}
      onChange={(value) =>
        setValues((v) => ({
          ...v,
          [key]: typeof value === "number" ? value : "",
        }))
      }
      error={invalid(key) || undefined}
      w={64}
    />
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setChecked(true);
    const { leaders, subLeaders, crew: members } = values;
    if (leaders === "" || subLeaders === "" || members === "") return;
    onSave({ leaders, subLeaders, crew: members });
  };
  const anyInvalid = (["leaders", "subLeaders", "crew"] as const).some(invalid);
  return (
    <form aria-label={`Besatzung von ${callSign}`} onSubmit={submit} noValidate>
      <Group align="flex-end" gap="xs">
        {field("leaders", "F")}
        {field("subLeaders", "UF")}
        {field("crew", "E")}
        <Button type="submit" disabled={busy}>
          Speichern
        </Button>
        <Button variant="subtle" onClick={onCancel}>
          Abbrechen
        </Button>
      </Group>
      {anyInvalid && (
        <Text size="xs" c="red" mt={4}>
          Bitte eine Zahl von 0 bis 99.
        </Text>
      )}
    </form>
  );
}

function SymbolForm({
  symbols,
  busy,
  onLink,
  onCancel,
}: {
  symbols: SymbolChoice[];
  busy: boolean;
  onLink: (mapSymbolId: string) => void;
  onCancel: () => void;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <Group align="flex-end" gap="xs">
      <Select
        label="Kartenzeichen"
        placeholder={
          symbols.length === 0
            ? "Kein freies Kartenzeichen"
            : "Kartenzeichen wählen"
        }
        data={symbols.map((s) => ({ value: s.id, label: s.label }))}
        value={chosen}
        onChange={setChosen}
        searchable
        disabled={symbols.length === 0}
        style={{ flex: 1 }}
      />
      <Button
        disabled={!chosen || busy}
        onClick={() => chosen && onLink(chosen)}
      >
        Verknüpfen
      </Button>
      <Button variant="subtle" onClick={onCancel}>
        Abbrechen
      </Button>
    </Group>
  );
}

/** Einen offenen Einsatz wählen, dem das Fahrzeug zugewiesen wird. */
function IncidentForm({
  incidents,
  busy,
  onAssign,
  onCancel,
}: {
  incidents: IncidentChoice[];
  busy: boolean;
  onAssign: (incidentId: string) => void;
  onCancel: () => void;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <Group align="flex-end" gap="xs">
      <Select
        label="Einsatz"
        placeholder={
          incidents.length === 0 ? "Kein offener Einsatz" : "Einsatz wählen"
        }
        data={incidents.map((i) => ({
          value: i.id,
          label: `${incidentLabel(i.number)} ${i.title}`,
        }))}
        value={chosen}
        onChange={setChosen}
        disabled={incidents.length === 0}
        style={{ flex: 1 }}
      />
      <Button
        disabled={!chosen || busy}
        onClick={() => chosen && onAssign(chosen)}
      >
        Zuweisen
      </Button>
      <Button variant="subtle" onClick={onCancel}>
        Abbrechen
      </Button>
    </Group>
  );
}
