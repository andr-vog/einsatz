"use client";

import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Group,
  Modal,
  Paper,
  Select,
  Stack,
  Switch,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import type { EntryContent } from "@/journal/entry-route";
import type { JournalEntryView } from "@/journal/JournalEntry";
import { JournalPanel } from "@/journal/JournalPanel";
import { berlinTimeOfDay } from "@/strength/strength";
import {
  StatusBadge,
  StatusControl,
  type VehicleView,
} from "@/vehicles/VehiclePanel";
import {
  IncidentForm,
  type IncidentFormValues,
  type SiteChoice,
  type SiteOption,
} from "./IncidentForm";
import { incidentLabel } from "./incident";
import "./incident-panel.css";

/** Ein Einsatz, wie Liste und Detailansicht ihn zeigen. */
export interface IncidentView {
  id: string;
  number: number;
  title: string;
  keyword: string | null;
  address: string | null;
  mapSymbolId: string | null;
  reporter: string | null;
  /** ISO-Zeitpunkte. */
  reportedAt: string;
  openedAt: string;
  closedAt: string | null;
  closed: boolean;
  /** Sein ETB. */
  entries: JournalEntryView[];
}

/** Ein eingesetztes Fahrzeug samt dem Einsatz, dem es zugewiesen ist. */
export type IncidentVehicleView = VehicleView & { incidentId: string | null };

export interface IncidentPanelProps {
  incidents: IncidentView[];
  vehicles: IncidentVehicleView[];
  /** Kartenzeichen zur Wahl als Einsatzstelle. */
  siteOptions: SiteOption[];
  correspondents: string[];
  /** Wieder öffnen nur Führung und Admin. */
  canLead: boolean;
  /** Ein abgeschlossener Rahmeneinsatz ändert sich nicht mehr. */
  readOnly: boolean;
  showClosed: boolean;
  onShowClosedChange: (show: boolean) => void;
  /** Der geöffnete Einsatz; die Lageansicht legt danach das Layout fest. */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Gelingt das Anlegen mit einem Hinweis (`notice`), zeigt die Liste ihn an. */
  onCreate: (
    values: IncidentFormValues & { site: SiteChoice; freeText: string | null },
  ) => Promise<ActionResult & { notice?: string }>;
  onUpdate: (
    id: string,
    values: IncidentFormValues & { mapSymbolId: string | null },
  ) => Promise<ActionResult>;
  onClose: (id: string) => Promise<ActionResult>;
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
  ) => Promise<ActionResult>;
  onCorrectEntry: (id: string, content: EntryContent) => Promise<ActionResult>;
  onAnnulEntry: (id: string) => Promise<ActionResult>;
}

/**
 * Die Einsätze eines Rahmeneinsatzes: die offenen (auf Wunsch auch die
 * abgeschlossenen) mit ihren Fahrzeugen, daneben die schlanke Detailansicht
 * des gewählten Einsatzes mit Ort, Fahrzeugen und seinem ETB.
 */
export function IncidentPanel(props: IncidentPanelProps) {
  const { incidents, vehicles, readOnly, showClosed, selectedId } = props;
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const shown = incidents.filter((i) => showClosed || !i.closed);
  const selected = incidents.find((i) => i.id === selectedId) ?? null;
  const open = incidents.filter((i) => !i.closed);

  return (
    <Box className="incident-panel" data-detail={selected ? "" : undefined}>
      <Stack className="incident-list" gap="sm">
        {notice && (
          <Alert
            role="status"
            color="blue"
            withCloseButton
            closeButtonLabel="Hinweis schließen"
            onClose={() => setNotice(null)}
          >
            {notice}
          </Alert>
        )}
        <Group justify="space-between" gap="xs">
          <Switch
            label="Abgeschlossene zeigen"
            checked={showClosed}
            onChange={(e) => props.onShowClosedChange(e.currentTarget.checked)}
          />
          {!readOnly && (
            <Button
              size="compact-sm"
              style={{ flexShrink: 0 }}
              onClick={() => setCreating(true)}
            >
              Neuer Einsatz
            </Button>
          )}
        </Group>
        {shown.length === 0 ? (
          <Text c="dimmed" size="sm">
            {open.length === 0 && incidents.length > 0
              ? "Kein offener Einsatz."
              : "Noch kein Einsatz."}
          </Text>
        ) : (
          <Stack
            gap="xs"
            component="ul"
            p={0}
            m={0}
            style={{ listStyle: "none" }}
          >
            {shown.map((incident) => (
              <IncidentRow
                key={incident.id}
                incident={incident}
                vehicles={vehicles.filter((v) => v.incidentId === incident.id)}
                selected={incident.id === selectedId}
                onSelect={() => props.onSelect(incident.id)}
              />
            ))}
          </Stack>
        )}
      </Stack>

      {selected && (
        <IncidentDetail
          key={selected.id}
          {...props}
          incident={selected}
          openIncidents={open}
        />
      )}

      <Modal
        opened={creating}
        onClose={() => setCreating(false)}
        title="Neuer Einsatz"
      >
        <IncidentForm
          siteOptions={props.siteOptions}
          submitLabel="Einsatz eröffnen"
          onCancel={() => setCreating(false)}
          onSubmit={async (values) => {
            const result = await props.onCreate(values);
            if (!result.error) {
              setCreating(false);
              setNotice(result.notice ?? null);
            }
            return result;
          }}
        />
      </Modal>
    </Box>
  );
}

function IncidentRow({
  incident,
  vehicles,
  selected,
  onSelect,
}: {
  incident: IncidentView;
  vehicles: IncidentVehicleView[];
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <Paper
      withBorder
      component="li"
      className="incident-row"
      data-closed={incident.closed ? "" : undefined}
      data-selected={selected ? "" : undefined}
    >
      <UnstyledButton
        p="xs"
        w="100%"
        onClick={onSelect}
        aria-label={`${incidentLabel(incident.number)} ${incident.title}`}
        aria-current={selected ? "true" : undefined}
      >
        <Group gap="xs" wrap="nowrap" align="flex-start">
          <Badge variant="filled" color={incident.closed ? "gray" : "red"}>
            {incidentLabel(incident.number)}
          </Badge>
          <Box style={{ minWidth: 0, flex: 1 }}>
            <Text fw={600}>{incident.title}</Text>
            <Text size="xs" c="dimmed">
              {[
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
          </Box>
        </Group>
      </UnstyledButton>
    </Paper>
  );
}

function IncidentDetail(
  props: IncidentPanelProps & {
    incident: IncidentView;
    openIncidents: IncidentView[];
  },
) {
  const { incident, vehicles, readOnly, canLead } = props;
  const action = useActionRunner();
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState(false);
  const assigned = vehicles.filter((v) => v.incidentId === incident.id);
  const changeable = !readOnly && !incident.closed;
  const site = props.siteOptions.find((o) => o.id === incident.mapSymbolId);
  const label = incidentLabel(incident.number);
  const run = (call: () => Promise<ActionResult>) => void action.run(call);

  const facts: [string, string | null][] = [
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
        <ActionIcon
          variant="subtle"
          aria-label="Zurück zu den Einsätzen"
          onClick={() => props.onSelect(null)}
        >
          <IconArrowLeft size={18} />
        </ActionIcon>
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
                onClick={() => setEditing(true)}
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

      <Stack gap="xs" component="section" aria-label={`ETB ${label}`}>
        <Text fw={600} size="sm">
          ETB
        </Text>
        <JournalPanel
          frameOperationId={incident.id}
          entries={incident.entries}
          correspondents={props.correspondents}
          onAdd={(content) => props.onAddEntry(incident.id, content)}
          onCorrect={props.onCorrectEntry}
          onAnnul={props.onAnnulEntry}
          visible
          readOnly={!changeable}
        />
      </Stack>

      <Modal
        opened={editing}
        onClose={() => setEditing(false)}
        title={`${label} bearbeiten`}
      >
        <IncidentForm
          initial={{
            title: incident.title,
            keyword: incident.keyword,
            address: incident.address,
            reporter: incident.reporter,
            reportedAt: incident.reportedAt,
            reportedTime: berlinTimeOfDay(incident.reportedAt),
          }}
          siteOptions={props.siteOptions}
          currentSiteId={incident.mapSymbolId}
          submitLabel="Speichern"
          onCancel={() => setEditing(false)}
          onSubmit={async ({ site, freeText: _, ...values }) => {
            const result = await props.onUpdate(incident.id, {
              ...values,
              mapSymbolId: typeof site === "object" ? site.mapSymbolId : null,
            });
            if (!result.error) setEditing(false);
            return result;
          }}
        />
      </Modal>

      <ConfirmationModal
        opened={closing}
        onClose={() => setClosing(false)}
        title={`${label} abschließen`}
        confirmLabel="Abschließen"
        onConfirm={() => props.onClose(incident.id)}
      >
        <Text size="sm">
          „{incident.title}“ abschließen?
          {assigned.length > 0 &&
            ` ${assigned.map((v) => v.callSign).join(", ")} ${assigned.length === 1 ? "kehrt" : "kehren"} in den Pool zurück.`}
        </Text>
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
      comboboxProps={{ withinPortal: false }}
    />
  );
}
