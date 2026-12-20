"use client";

import {
  Alert,
  Badge,
  Box,
  Button,
  Group,
  Modal,
  NativeSelect,
  Paper,
  Select,
  Stack,
  Switch,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import Link from "next/link";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { ErrorAlert } from "@/app/ErrorAlert";
import { IconButton } from "@/app/IconButton";
import { useActionRunner } from "@/app/useActionRunner";
import type { DeviceEntryInput } from "@/journal/device-entry";
import type { EntryContent } from "@/journal/entry-route";
import type { JournalEntryView } from "@/journal/JournalEntry";
import { JournalPanel } from "@/journal/JournalPanel";
import {
  SITE_PIN_COLOR,
  SITE_PIN_STATES,
  SITE_PIN_TEXT,
  type SitePinState,
  sitePinState,
} from "@/map/site-pin";
import { recordLabel } from "@/patient-records/closures";
import { berlinTimeOfDay } from "@/strength/strength";
import {
  StatusBadge,
  StatusControl,
  type VehicleView,
} from "@/vehicles/VehiclePanel";
import { useVehicleDrop } from "@/vehicles/vehicle-drag";
import {
  IncidentForm,
  type IncidentFormValues,
  type LocateResult,
  type SectionOption,
  type SiteChoice,
  type SiteOption,
} from "./IncidentForm";
import { incidentLabel } from "./incident";
import { SectionsModal } from "./SectionsModal";
import "./incident-panel.css";

/** Ein Einsatz, wie Liste und Detailansicht ihn zeigen. */
export interface IncidentView {
  id: string;
  number: number;
  title: string;
  keyword: string | null;
  address: string | null;
  mapSymbolId: string | null;
  sectionId: string | null;
  reporter: string | null;
  /** ISO-Zeitpunkte. */
  reportedAt: string;
  openedAt: string;
  closedAt: string | null;
  closed: boolean;
  /** Sein ETB. */
  entries: JournalEntryView[];
}

/**
 * Ein offenes Patientenprotokoll in der Lage: nur Nummer, Einsatz und wer es
 * führt, wie im ETB; keine Inhalte.
 */
export interface IncidentPatientView {
  number: number;
  incidentId: string | null;
  holder: string;
  /** ISO-Zeitpunkt der Aufnahme. */
  createdAt: string;
}

/** Ein eingesetztes Fahrzeug samt dem Einsatz, dem es zugewiesen ist. */
export type IncidentVehicleView = VehicleView & { incidentId: string | null };

export interface IncidentPanelProps {
  incidents: IncidentView[];
  vehicles: IncidentVehicleView[];
  /**
   * Die offenen Patientenprotokolle (Spezifikation 20): „P 12“ am Einsatz,
   * Patienten ohne Einsatz in einer eigenen Gruppe unter den Einsätzen.
   */
  patients?: IncidentPatientView[];
  /** Die Seite der Patientenprotokolle; ein Patient ohne Einsatz verlinkt darauf. */
  patientsUrl?: string | null;
  /** Kartenzeichen zur Wahl als Einsatzstelle. */
  siteOptions: SiteOption[];
  /** Die Abschnitte des Rahmeneinsatzes, nach Name. */
  sections: SectionOption[];
  correspondents: string[];
  /** Wieder öffnen nur Führung und Admin. */
  canLead: boolean;
  /** Ein abgeschlossener Rahmeneinsatz ändert sich nicht mehr. */
  readOnly: boolean;
  /**
   * Ob sich Einsätze anlegen lassen; in der Vorbereitung nicht, Abschnitte
   * aber schon.
   */
  canCreate?: boolean;
  showClosed: boolean;
  onShowClosedChange: (show: boolean) => void;
  /** Der geöffnete Einsatz; die Lageansicht legt danach das Layout fest. */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCreate: (
    values: IncidentFormValues & { site: SiteChoice; freeText: string | null },
  ) => Promise<ActionResult>;
  onCreateSection: (name: string) => Promise<ActionResult>;
  onRenameSection: (id: string, name: string) => Promise<ActionResult>;
  /**
   * „Einsatz hier anlegen“ aus der Standortanzeige: öffnet „Neuer Einsatz“
   * mit diesem Punkt als Ort und Einsatzstelle; `onNewIncidentAtDone` meldet,
   * dass das Formular wieder zu ist.
   */
  newIncidentAt?: { lat: number; lng: number } | null;
  onNewIncidentAtDone?: () => void;
  /** „Auf Karte suchen“ im Formular eines Einsatzes (anlegen und bearbeiten). */
  onLocate?: (address: string) => Promise<LocateResult>;
  onUpdate: (
    id: string,
    /** Nur die geänderten Angaben; was fehlt, bleibt. */
    values: IncidentUpdate,
  ) => Promise<ActionResult>;
  /** Abschließen; mit `handOverTo` „an UHS übergeben“. */
  onClose: (id: string, handOverTo?: string | null) => Promise<ActionResult>;
  /** Die UHS, an die sich ein Einsatz beim Abschluss übergeben lässt. */
  uhs?: { id: string; name: string }[];
  onReopen: (id: string) => Promise<ActionResult>;
  onAssign: (vehicleId: string, incidentId: string) => Promise<ActionResult>;
  onReturnToPool: (vehicleId: string) => Promise<ActionResult>;
  onSetStatus: (vehicleId: string, status: number) => Promise<ActionResult>;
  onRequestSpeech: (
    vehicleId: string,
    request: number,
  ) => Promise<ActionResult>;
  onAddEntry: (
    incidentId: string,
    content: EntryContent,
    device?: DeviceEntryInput,
  ) => Promise<ActionResult>;
  /** Der angemeldete Name für den Offline-Modus des ETB (siehe `JournalPanel`). */
  offlineAuthor?: string;
  onCorrectEntry: (id: string, content: EntryContent) => Promise<ActionResult>;
  onAnnulEntry: (id: string) => Promise<ActionResult>;
}

/**
 * Die Einsätze eines Rahmeneinsatzes: die offenen (auf Wunsch auch die
 * abgeschlossenen) mit ihren Fahrzeugen, daneben die schlanke Detailansicht
 * des gewählten Einsatzes mit Ort, Fahrzeugen und seinem ETB.
 */
export function IncidentPanel(props: IncidentPanelProps) {
  const { incidents, selectedId } = props;
  const [creating, setCreating] = useState(false);
  const newIncidentAt = props.newIncidentAt ?? null;
  const closeNewIncident = () => {
    setCreating(false);
    props.onNewIncidentAtDone?.();
  };
  const selected = incidents.find((i) => i.id === selectedId) ?? null;

  return (
    <Box className="incident-panel" data-detail={selected ? "" : undefined}>
      <IncidentList {...props} onNew={() => setCreating(true)} />

      {selected && (
        <IncidentDetail
          key={selected.id}
          {...props}
          incident={selected}
          openIncidents={incidents.filter((i) => !i.closed)}
        />
      )}

      <Modal
        opened={creating || newIncidentAt !== null}
        onClose={closeNewIncident}
        title="Neuer Einsatz"
      >
        <NewIncidentForm {...props} onDone={closeNewIncident} />
      </Modal>
    </Box>
  );
}

/** „Neuer Einsatz“: das Formular, mit dem Punkt aus „Einsatz hier anlegen“. */
export function NewIncidentForm(
  props: Pick<
    IncidentPanelProps,
    "siteOptions" | "sections" | "newIncidentAt" | "onLocate" | "onCreate"
  > & { onDone: () => void },
) {
  return (
    <IncidentForm
      siteOptions={props.siteOptions}
      sections={props.sections}
      initialPosition={props.newIncidentAt ?? undefined}
      submitLabel="Einsatz eröffnen"
      onLocate={props.onLocate}
      onCancel={props.onDone}
      onSubmit={async (values) => {
        const result = await props.onCreate(values);
        if (!result.error) props.onDone();
        return result;
      }}
    />
  );
}

/**
 * Die Liste der Einsätze mit Filter, Abschnitten und „Neuer Einsatz“; im
 * Raster des Hauptfensters (Spezifikation 18) als Einsatzleiste unten, die
 * Zustände nebeneinander.
 */
export function IncidentList(
  props: Omit<IncidentPanelProps, "onCreate"> & {
    /** „Neuer Einsatz“; ohne fehlt der Knopf (das Raster legt in der Maske an). */
    onNew?: () => void;
    /** Unerledigt, laufend und abgeschlossen nebeneinander statt untereinander. */
    columns?: boolean;
    /** Ein auf einen offenen Einsatz gezogenes Fahrzeug wird ihm zugewiesen. */
    acceptsVehicles?: boolean;
  },
) {
  const action = useActionRunner();
  const { incidents, vehicles, sections, readOnly, showClosed, selectedId } =
    props;
  const patients = props.patients ?? [];
  const withoutIncident = patients.filter((p) => p.incidentId === null);
  const canCreate = props.canCreate ?? true;
  const [editingSections, setEditingSections] = useState(false);
  const [sectionFilter, setSectionFilter] = useState(ALL_SECTIONS);
  const [grouping, setGrouping] = useState(false);
  const sectionName = new Map(sections.map((s) => [s.id, s.name]));
  // Ein gewählter Abschnitt, den es nicht (mehr) in der Liste gibt, gilt als
  // „alle“; eine Umbenennung ändert den Filter nicht, er hält die ID.
  const filter =
    sectionFilter === NO_SECTION || sectionName.has(sectionFilter)
      ? sectionFilter
      : ALL_SECTIONS;
  const withoutFilter = incidents.filter((i) => showClosed || !i.closed);
  const shown = withoutFilter.filter(
    (i) => filter === ALL_SECTIONS || (i.sectionId ?? NO_SECTION) === filter,
  );
  const open = incidents.filter((i) => !i.closed);
  const grouped = grouping && sections.length > 0;
  const stateOf = (incident: IncidentView) =>
    sitePinState({
      closed: incident.closed,
      assigned: vehicles.some((v) => v.incidentId === incident.id),
    });
  // Wie in der Liste von EDP: unerledigt vor laufend vor abgeschlossen,
  // innerhalb eines Zustands in der Reihenfolge der Nummern.
  const byState = (items: IncidentView[]) =>
    SITE_PIN_STATES.flatMap((state) =>
      items.filter((i) => stateOf(i) === state),
    );
  const groups = grouped
    ? [
        ...sections.map((s) => ({ name: s.name, id: s.id, label: null })),
        { name: "Ohne Abschnitt", id: NO_SECTION, label: null },
      ]
        .map((g) => ({
          ...g,
          label: g.id === NO_SECTION ? "Ohne Abschnitt" : `Abschnitt ${g.name}`,
          items: byState(
            shown.filter((i) => (i.sectionId ?? NO_SECTION) === g.id),
          ),
        }))
        .filter((g) => g.items.length > 0)
    : SITE_PIN_STATES.map((state) => {
        const items = shown.filter((i) => stateOf(i) === state);
        const name = STATE_HEADINGS[state];
        return {
          name: `${name} (${items.length})`,
          id: state,
          label: name,
          items,
        };
      }).filter((g) => g.items.length > 0);
  const list = (items: IncidentView[]) => (
    <Stack gap="xs" component="ul" p={0} m={0} style={{ listStyle: "none" }}>
      {items.map((incident) => (
        <IncidentRow
          key={incident.id}
          incident={incident}
          state={stateOf(incident)}
          sectionName={
            grouped || !incident.sectionId
              ? null
              : (sectionName.get(incident.sectionId) ?? null)
          }
          vehicles={vehicles.filter((v) => v.incidentId === incident.id)}
          patients={patients.filter((p) => p.incidentId === incident.id)}
          selected={incident.id === selectedId}
          onSelect={() => props.onSelect(incident.id)}
          onDropVehicle={
            props.acceptsVehicles && !readOnly && !incident.closed
              ? (vehicleId) => {
                  const vehicle = vehicles.find((v) => v.id === vehicleId);
                  if (vehicle && vehicle.incidentId !== incident.id)
                    action.run(() => props.onAssign(vehicleId, incident.id));
                }
              : null
          }
        />
      ))}
    </Stack>
  );

  return (
    <Stack
      className="incident-list"
      gap="sm"
      data-columns={props.columns ? "" : undefined}
    >
      <ErrorAlert error={action.error} onClose={() => action.setError(null)} />
      <Group justify="space-between" gap="xs">
        <Switch
          label="Abgeschlossene zeigen"
          checked={showClosed}
          onChange={(e) => props.onShowClosedChange(e.currentTarget.checked)}
        />
        {!readOnly && (
          <Group gap="xs" wrap="nowrap">
            <Button
              size="compact-sm"
              variant="default"
              style={{ flexShrink: 0 }}
              onClick={() => setEditingSections(true)}
            >
              Abschnitte …
            </Button>
            {canCreate && props.onNew && (
              <Button
                size="compact-sm"
                style={{ flexShrink: 0 }}
                onClick={props.onNew}
              >
                Neuer Einsatz
              </Button>
            )}
          </Group>
        )}
      </Group>
      {!canCreate && props.onNew && (
        <Text c="dimmed" size="sm">
          Einsätze lassen sich erst nach „Dienst eröffnen“ anlegen.
        </Text>
      )}
      {sections.length > 0 && (
        <Group gap="xs" align="center">
          <Select
            aria-label="Abschnitt zeigen"
            size="xs"
            allowDeselect={false}
            data={[
              { value: ALL_SECTIONS, label: "Alle Abschnitte" },
              ...sections.map((s) => ({ value: s.id, label: s.name })),
              { value: NO_SECTION, label: "Ohne Abschnitt" },
            ]}
            value={filter}
            onChange={(value) => setSectionFilter(value ?? ALL_SECTIONS)}
            style={{ flex: 1, minWidth: 140 }}
          />
          <Switch
            label="Nach Abschnitt gruppieren"
            checked={grouping}
            onChange={(e) => setGrouping(e.currentTarget.checked)}
          />
        </Group>
      )}
      {shown.length === 0 ? (
        <Text c="dimmed" size="sm">
          {withoutFilter.length > 0
            ? "Kein Einsatz in diesem Abschnitt."
            : open.length === 0 && incidents.length > 0
              ? "Kein offener Einsatz."
              : canCreate && !readOnly
                ? "Noch kein Einsatz. Mit „Neuer Einsatz“ den ersten anlegen."
                : "Noch kein Einsatz."}
        </Text>
      ) : (
        <Box className="incident-groups">
          {groups.map((group) => (
            <Stack
              key={group.id}
              gap={4}
              component="section"
              aria-label={group.label}
            >
              <Text fw={600} size="sm" c="dimmed">
                {group.name}
              </Text>
              {list(group.items)}
            </Stack>
          ))}
        </Box>
      )}

      {withoutIncident.length > 0 && (
        <PatientsWithoutIncident
          patients={withoutIncident}
          patientsUrl={props.patientsUrl ?? null}
        />
      )}

      <SectionsModal
        opened={editingSections}
        onClose={() => setEditingSections(false)}
        sections={sections}
        onCreate={props.onCreateSection}
        onRename={props.onRenameSection}
      />
    </Stack>
  );
}

/** Die Angaben eines Einsatzes, wie das Bearbeiten-Formular sie ändert. */
type IncidentChanges = Partial<
  IncidentFormValues & { mapSymbolId: string | null }
>;

/** Was Speichern ändert: die Angaben, statt eines Kartenzeichens auch eine Position. */
type IncidentUpdate = IncidentChanges & {
  /** Die Einsatzstelle an diese Position (nach „Auf Karte suchen“). */
  sitePosition?: { lat: number; lng: number };
};

function withoutKey<T extends object, K extends keyof T>(
  value: T,
  key: K,
): Omit<T, K> {
  const { [key]: _, ...rest } = value;
  return rest;
}

/**
 * Nur die Angaben, die im Formular von `before` (dem Stand beim Öffnen)
 * abweichen; so überschreibt Speichern keine gleichzeitige Änderung eines
 * anderen an einer anderen Angabe.
 */
function changedDetails(
  before: IncidentView,
  after: Required<IncidentChanges>,
): IncidentChanges {
  const changes: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof IncidentChanges)[]) {
    if (after[key] !== before[key]) changes[key] = after[key];
  }
  return changes as IncidentChanges;
}

/** Die Angaben eines Einsatzes, die das Bearbeiten-Formular zeigt, mit ihrem Namen. */
const EDITED_FIELDS: [keyof IncidentView, string][] = [
  ["title", "Bezeichnung"],
  ["keyword", "Stichwort"],
  ["address", "Ort"],
  ["reporter", "Melder"],
  ["reportedAt", "Meldezeitpunkt"],
  ["sectionId", "Abschnitt"],
  ["mapSymbolId", "Einsatzstelle"],
];

/**
 * Was ein anderer an einem Einsatz geändert hat, seit das Bearbeiten-Formular
 * offen ist (Spezifikation 17): die Namen der Angaben, leer wenn nichts.
 */
export function changedSinceOpened(
  opened: IncidentView,
  current: IncidentView,
): string[] {
  return EDITED_FIELDS.filter(([key]) => opened[key] !== current[key]).map(
    ([, name]) => name,
  );
}

/** Filterwerte neben den IDs der Abschnitte. */
const ALL_SECTIONS = "all";
const NO_SECTION = "none";

/** Die Überschriften der Liste, wenn sie nicht nach Abschnitt gruppiert ist. */
const STATE_HEADINGS: Record<SitePinState, string> = {
  unerledigt: "Unerledigt",
  laufend: "Laufend",
  abgeschlossen: "Abgeschlossen",
};

/**
 * Patienten ohne Einsatz (Andreas, 06.12.2026), etwa einer, der an den RTW
 * kam: „P 4 · Helfer 3 (RTW 1/83-1) · seit 10:12“, verlinkt auf die
 * Patientenprotokolle.
 */
function PatientsWithoutIncident({
  patients,
  patientsUrl,
}: {
  patients: IncidentPatientView[];
  patientsUrl: string | null;
}) {
  return (
    <Stack gap={4} component="section" aria-label="Patienten ohne Einsatz">
      <Text fw={600} size="sm" c="dimmed">
        Patienten ohne Einsatz ({patients.length})
      </Text>
      <Stack gap="xs" component="ul" p={0} m={0} style={{ listStyle: "none" }}>
        {patients.map((patient) => {
          const content = (
            <Group gap="xs" wrap="nowrap" p="xs">
              <Badge variant="light" color="red">
                {recordLabel(patient.number)}
              </Badge>
              <Text size="sm" style={{ flex: 1, minWidth: 0 }}>
                {patient.holder}
              </Text>
              <Text size="xs" c="dimmed">
                seit {berlinTimeOfDay(patient.createdAt)}
              </Text>
            </Group>
          );
          return (
            <Paper withBorder component="li" key={patient.number}>
              {patientsUrl ? (
                <UnstyledButton
                  component={Link}
                  href={`${patientsUrl}/${patient.number}`}
                  w="100%"
                >
                  {content}
                </UnstyledButton>
              ) : (
                content
              )}
            </Paper>
          );
        })}
      </Stack>
    </Stack>
  );
}

function IncidentRow({
  incident,
  state,
  sectionName,
  vehicles,
  patients,
  selected,
  onSelect,
  onDropVehicle,
}: {
  incident: IncidentView;
  /** Unerledigt, laufend oder abgeschlossen; färbt „E 3“ wie die Stecknadel. */
  state: SitePinState;
  /** Der Abschnitt, wenn die Liste nicht schon danach gruppiert ist. */
  sectionName: string | null;
  vehicles: IncidentVehicleView[];
  /** Die offenen Patientenprotokolle des Einsatzes. */
  patients: IncidentPatientView[];
  selected: boolean;
  onSelect: () => void;
  /** Ein hierher gezogenes Fahrzeug; ohne nimmt die Zeile keins an. */
  onDropVehicle: ((vehicleId: string) => void) | null;
}) {
  const drop = useVehicleDrop(onDropVehicle);
  return (
    <Paper
      withBorder
      component="li"
      className="incident-row"
      data-closed={incident.closed ? "" : undefined}
      data-selected={selected ? "" : undefined}
      data-drop-over={drop.over ? "" : undefined}
      {...drop.props}
    >
      <UnstyledButton
        p="xs"
        w="100%"
        onClick={onSelect}
        aria-label={`${incidentLabel(incident.number)} ${incident.title}`}
        aria-current={selected ? "true" : undefined}
      >
        <Group gap="xs" wrap="nowrap" align="flex-start">
          <Badge
            variant="filled"
            color={SITE_PIN_COLOR[state]}
            title={SITE_PIN_TEXT[state]}
          >
            {incidentLabel(incident.number)}
          </Badge>
          <Box style={{ minWidth: 0, flex: 1 }}>
            <Text fw={600}>{incident.title}</Text>
            <Text size="xs" c="dimmed">
              {[
                sectionName,
                incident.keyword,
                incident.address,
                incident.closed
                  ? "abgeschlossen"
                  : `seit ${berlinTimeOfDay(incident.reportedAt)}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            {vehicles.length > 0 && (
              <Group gap={6} mt={4}>
                {vehicles.map((v) => (
                  <Group key={v.id} gap={2} wrap="nowrap">
                    <Text size="xs">{v.callSign}</Text>
                    <StatusBadge status={v.status} />
                  </Group>
                ))}
              </Group>
            )}
            {patients.length > 0 && (
              <Group gap={4} mt={4} aria-label="Patienten">
                {patients.map((p) => (
                  <Badge
                    key={p.number}
                    size="sm"
                    variant="light"
                    color="red"
                    title={p.holder}
                  >
                    {recordLabel(p.number)}
                  </Badge>
                ))}
              </Group>
            )}
          </Box>
        </Group>
      </UnstyledButton>
    </Paper>
  );
}

/** Ein Einsatz: Angaben, Fahrzeuge und sein ETB. */
export function IncidentDetail(
  props: IncidentPanelProps & {
    incident: IncidentView;
    openIncidents: IncidentView[];
    /** Ohne den Pfeil zurück; die Einsatzmaske hat ihren eigenen. */
    hideBack?: boolean;
    /** Ohne Fahrzeuge; im Raster disponiert die Fahrzeugdisposition daneben. */
    hideVehicles?: boolean;
  },
) {
  const { incident, vehicles, readOnly, canLead } = props;
  const action = useActionRunner();
  // Der Stand beim Öffnen des Formulars: nur was davon abweicht, wird gesendet.
  const [editing, setEditing] = useState<IncidentView | null>(null);
  const [closing, setClosing] = useState(false);
  // Beim Abschluss: an welche UHS übergeben, leer für einen schlichten Abschluss.
  const [closeTo, setCloseTo] = useState("");
  const uhs = props.uhs ?? [];
  const assigned = vehicles.filter((v) => v.incidentId === incident.id);
  const changeable = !readOnly && !incident.closed;
  const site = props.siteOptions.find((o) => o.id === incident.mapSymbolId);
  const label = incidentLabel(incident.number);
  const run = (call: () => Promise<ActionResult>) => void action.run(call);

  const section = props.sections.find((s) => s.id === incident.sectionId);
  const facts: [string, string | null][] = [
    ["Abschnitt", section?.name ?? null],
    ["Stichwort", incident.keyword],
    ["Ort", incident.address],
    ["Einsatzstelle", site?.label ?? null],
    ["Melder", incident.reporter],
    ["Gemeldet", berlinTimeOfDay(incident.reportedAt)],
    ["Eröffnet", berlinTimeOfDay(incident.openedAt)],
    [
      "Abgeschlossen",
      incident.closedAt ? berlinTimeOfDay(incident.closedAt) : null,
    ],
  ];

  return (
    <Stack
      className="incident-detail"
      gap="sm"
      component="section"
      aria-label={`${label} ${incident.title}`}
    >
      <Group gap="xs" wrap="nowrap" align="flex-start">
        {!props.hideBack && (
          <IconButton
            variant="subtle"
            label="Zurück zu den Einsätzen"
            onClick={() => props.onSelect(null)}
          >
            <IconArrowLeft size={18} />
          </IconButton>
        )}
        <Box style={{ minWidth: 0, flex: 1 }}>
          <Text fw={700}>
            {label} · {incident.title}
          </Text>
          {incident.closed && (
            <Badge color="gray" variant="light">
              abgeschlossen
            </Badge>
          )}
        </Box>
      </Group>

      <ErrorAlert error={action.error} onClose={() => action.setError(null)} />

      <Stack gap={2} component="dl" m={0}>
        {facts
          .filter(([, value]) => value)
          .map(([name, value]) => (
            <Group key={name} gap="xs" wrap="nowrap">
              <Text size="sm" c="dimmed" component="dt" w={110}>
                {name}
              </Text>
              <Text size="sm" component="dd" m={0}>
                {value}
              </Text>
            </Group>
          ))}
      </Stack>

      {!readOnly && (
        <Group gap="xs">
          {changeable && (
            <>
              <Button
                size="compact-sm"
                variant="default"
                onClick={() => setEditing(incident)}
              >
                Bearbeiten
              </Button>
              <Button
                size="compact-sm"
                color="red"
                onClick={() => setClosing(true)}
              >
                Abschließen …
              </Button>
            </>
          )}
          {incident.closed && canLead && (
            <Button
              size="compact-sm"
              variant="default"
              disabled={action.busy}
              onClick={() => run(() => props.onReopen(incident.id))}
            >
              Wieder öffnen
            </Button>
          )}
        </Group>
      )}

      {!props.hideVehicles && (
        <Stack gap="xs" component="section" aria-label="Fahrzeuge">
          <Text fw={600} size="sm">
            Fahrzeuge
          </Text>
          {assigned.length === 0 ? (
            <Text c="dimmed" size="sm">
              Kein Fahrzeug zugewiesen.
            </Text>
          ) : (
            assigned.map((v) => (
              <Group key={v.id} justify="space-between" wrap="nowrap">
                <Text size="sm">{v.callSign}</Text>
                <Group gap={4} wrap="nowrap">
                  <StatusControl
                    status={v.status}
                    readOnly={readOnly}
                    busy={action.busy}
                    onSetStatus={(status) =>
                      run(() => props.onSetStatus(v.id, status))
                    }
                    onRequestSpeech={(request) =>
                      run(() => props.onRequestSpeech(v.id, request))
                    }
                  />
                  {changeable && (
                    <Button
                      size="compact-xs"
                      variant="light"
                      disabled={action.busy}
                      aria-label={`${v.callSign} zurück in den Pool`}
                      onClick={() => run(() => props.onReturnToPool(v.id))}
                    >
                      Zurück in den Pool
                    </Button>
                  )}
                </Group>
              </Group>
            ))
          )}
          {changeable && (
            <AssignSelect
              vehicles={vehicles.filter((v) => v.incidentId !== incident.id)}
              openIncidents={props.openIncidents}
              busy={action.busy}
              onAssign={(vehicleId) =>
                run(() => props.onAssign(vehicleId, incident.id))
              }
            />
          )}
        </Stack>
      )}

      <Stack gap="xs" component="section" aria-label={`ETB ${label}`}>
        <Text fw={600} size="sm">
          ETB
        </Text>
        <JournalPanel
          frameOperationId={incident.id}
          target={{
            kind: "einsatz",
            id: incident.id,
            label: `${incidentLabel(incident.number)} ${incident.title}`,
          }}
          entries={incident.entries}
          correspondents={props.correspondents}
          onAdd={(content, device) =>
            props.onAddEntry(incident.id, content, device)
          }
          offlineAuthor={props.offlineAuthor}
          onCorrect={props.onCorrectEntry}
          onAnnul={props.onAnnulEntry}
          visible
          readOnly={!changeable}
        />
      </Stack>

      <Modal
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={`${label} bearbeiten`}
      >
        {editing && changedSinceOpened(editing, incident).length > 0 && (
          <Alert color="orange" mb="sm" title="Inzwischen geändert">
            Während du bearbeitest, hat jemand anderes{" "}
            {changedSinceOpened(editing, incident).join(", ")} geändert.
            Speichern ändert nur, was du selbst geändert hast; schließe das
            Formular, um den neuen Stand zu sehen.
          </Alert>
        )}
        {editing && (
          <IncidentForm
            initial={{
              title: editing.title,
              keyword: editing.keyword,
              address: editing.address,
              reporter: editing.reporter,
              reportedAt: editing.reportedAt,
              reportedTime: berlinTimeOfDay(editing.reportedAt),
              sectionId: editing.sectionId,
            }}
            siteOptions={props.siteOptions}
            sections={props.sections}
            currentSiteId={editing.mapSymbolId}
            submitLabel="Speichern"
            onLocate={props.onLocate}
            onCancel={() => setEditing(null)}
            onSubmit={async ({ site, freeText: _, ...values }) => {
              // Eine gefundene Position setzt die Einsatzstelle dorthin;
              // sonst gilt das gewählte Kartenzeichen (oder keines).
              const sitePosition =
                typeof site === "object" && "lat" in site ? site : null;
              const details = changedDetails(editing, {
                ...values,
                mapSymbolId:
                  typeof site === "object" && "mapSymbolId" in site
                    ? site.mapSymbolId
                    : null,
              });
              const changes: IncidentUpdate = sitePosition
                ? {
                    ...withoutKey(details, "mapSymbolId"),
                    sitePosition: {
                      lat: sitePosition.lat,
                      lng: sitePosition.lng,
                    },
                  }
                : details;
              const result =
                Object.keys(changes).length === 0
                  ? {}
                  : await props.onUpdate(incident.id, changes);
              if (!result.error) setEditing(null);
              return result;
            }}
          />
        )}
      </Modal>

      <ConfirmationModal
        opened={closing}
        onClose={() => setClosing(false)}
        title={`${label} abschließen`}
        confirmLabel={
          closeTo
            ? `An ${uhs.find((u) => u.id === closeTo)?.name ?? "UHS"} übergeben`
            : "Abschließen"
        }
        onConfirm={() => props.onClose(incident.id, closeTo || null)}
      >
        <Stack gap="sm">
          <Text size="sm">
            „{incident.title}“ abschließen?
            {assigned.length > 0 &&
              ` ${assigned.map((v) => v.callSign).join(", ")} ${assigned.length === 1 ? "kehrt" : "kehren"} in den Pool zurück.`}
          </Text>
          {uhs.length > 0 && (
            <NativeSelect
              label="Wie endet der Einsatz?"
              value={closeTo}
              onChange={(e) => setCloseTo(e.currentTarget.value)}
              data={[
                { value: "", label: "Abgeschlossen" },
                ...uhs.map((u) => ({
                  value: u.id,
                  label: `An ${u.name} übergeben`,
                })),
              ]}
              description={
                closeTo
                  ? "Die UHS sieht den Einsatz unter „Angekündigt“."
                  : undefined
              }
            />
          )}
        </Stack>
      </ConfirmationModal>
    </Stack>
  );
}

/** Ein Fahrzeug aus dem Pool zuweisen, oder eines aus einem anderen Einsatz umdisponieren. */
function AssignSelect({
  vehicles,
  openIncidents,
  busy,
  onAssign,
}: {
  vehicles: IncidentVehicleView[];
  openIncidents: IncidentView[];
  busy: boolean;
  onAssign: (vehicleId: string) => void;
}) {
  const numberOf = new Map(openIncidents.map((i) => [i.id, i.number]));
  const data = vehicles.map((v) => {
    const number = v.incidentId ? numberOf.get(v.incidentId) : undefined;
    return {
      value: v.id,
      label: `${v.callSign} (Status ${v.status}${number ? `, ${incidentLabel(number)}` : ""})`,
      group: number ? "In einem anderen Einsatz" : "Im Pool",
    };
  });
  if (data.length === 0) {
    return (
      <Text c="dimmed" size="xs">
        Kein weiteres Fahrzeug eingesetzt.
      </Text>
    );
  }
  const groups = ["Im Pool", "In einem anderen Einsatz"]
    .map((group) => ({
      group,
      items: data
        .filter((d) => d.group === group)
        .map(({ value, label }) => ({ value, label })),
    }))
    .filter((g) => g.items.length > 0);
  return (
    <Select
      label="Fahrzeug zuweisen"
      placeholder="Fahrzeug wählen"
      data={groups}
      value={null}
      disabled={busy}
      onChange={(value) => value && onAssign(value)}
    />
  );
}
