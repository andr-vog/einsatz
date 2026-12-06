"use client";

import {
  ActionIcon,
  Badge,
  Button,
  Group,
  Modal,
  Stack,
  Table,
  Text,
  Textarea,
  UnstyledButton,
} from "@mantine/core";
import { IconPencil } from "@tabler/icons-react";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import { formatEntryRoute } from "@/journal/entry-route";
import type { MapAdapterFactory } from "@/map/adapter";
import { StrengthFigures } from "@/strength/StrengthFigures";
import { berlinTimeOfDay, totalPersonsOf } from "@/strength/strength";
import {
  isFull,
  occupancyLabel,
  patientsLabel,
  uhsSummary,
} from "@/uhs/uhs-section";
import {
  fmsStatusColor,
  fmsStatusText,
  isFmsStatus,
  isSpeechRequest,
  speechRequestColor,
  speechRequestText,
} from "@/vehicles/fms";
import { MapWidget } from "./DashboardMapWidget";
import type {
  DashboardData,
  DashboardIncident,
  DashboardVehicle,
} from "./data";
import type {
  IncidentsSettings,
  JournalSettings,
  NoteSettings,
  StagingSettings,
  StatusSettings,
  StrengthSettings,
  UhsSettings,
  VehiclesSettings,
  Widget,
} from "./layout";
import {
  formatAge,
  incidentsToShow,
  isNewIncident,
  journalToShow,
  statusCounts,
  vehiclesToShow,
} from "./widget-data";

/** Was jeder Baustein bekommt. */
export interface WidgetContext {
  data: DashboardData;
  /** Die Uhr des Dashboards (ms), damit alle Bausteine gleich ticken. */
  now: number;
  /** Öffnet einen Einsatz im Hauptfenster desselben Rechners. */
  onOpenIncident: (number: number) => void;
  /** Ändert die Notiz des Rahmeneinsatzes; nur für Admin und Führung. */
  onSaveNote?: (text: string) => Promise<ActionResult>;
  /** Für Tests: eine Karte ohne Leaflet. */
  mapFactory?: MapAdapterFactory;
}

/** Der Inhalt eines Bausteins nach seiner Art (Spezifikation 23). */
export function WidgetContent({
  widget,
  ...context
}: WidgetContext & { widget: Widget }) {
  switch (widget.kind) {
    case "fahrzeuge":
      return <VehiclesWidget settings={widget.settings} {...context} />;
    case "statusuebersicht":
      return <StatusWidget settings={widget.settings} {...context} />;
    case "einsaetze":
      return <IncidentsWidget settings={widget.settings} {...context} />;
    case "staerke":
      return <StrengthWidget settings={widget.settings} {...context} />;
    case "patienten":
      return <PatientsWidget {...context} />;
    case "etb":
      return <JournalWidget settings={widget.settings} {...context} />;
    case "uhr":
      return <ClockWidget {...context} />;
    case "uhs":
      return <UhsWidget settings={widget.settings} {...context} />;
    case "bereitstellung":
      return <StagingWidget settings={widget.settings} {...context} />;
    case "notiz":
      return <NoteWidget settings={widget.settings} {...context} />;
    case "lagekarte":
      return (
        <MapWidget
          settings={widget.settings}
          data={context.data}
          onOpenIncident={context.onOpenIncident}
          factory={context.mapFactory}
        />
      );
  }
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <Text c="dimmed" size="sm">
      {children}
    </Text>
  );
}

const statusColor = (status: number) =>
  isFmsStatus(status) ? fmsStatusColor(status) : "gray";
const statusText = (status: number) =>
  isFmsStatus(status) ? fmsStatusText(status) : `Status ${status}`;

function VehicleTile({
  vehicle,
  now,
  onOpenIncident,
}: {
  vehicle: DashboardVehicle;
  now: number;
  onOpenIncident: (number: number) => void;
}) {
  const speech =
    vehicle.speechRequest !== null && isSpeechRequest(vehicle.speechRequest)
      ? vehicle.speechRequest
      : null;
  const where =
    vehicle.incidentNumber !== null
      ? `E ${vehicle.incidentNumber}`
      : (vehicle.stagingRoomName ?? "Pool");
  const content = (
    <>
      <Group gap={6} wrap="nowrap" justify="space-between">
        <Text fw={700} className="dashboard-vehicle__name" truncate>
          {vehicle.callSign}
        </Text>
        <span
          className={`dashboard-fms dashboard-fms--${statusColor(vehicle.status)}`}
          title={statusText(vehicle.status)}
        >
          {vehicle.status}
        </span>
      </Group>
      <Group gap={6} wrap="nowrap" justify="space-between">
        <Text size="xs" c="dimmed" truncate>
          {vehicle.vehicleType}
          {vehicle.foreign ? " · Fremd" : ""} · {where}
        </Text>
        <Text size="xs" c="dimmed">
          {formatAge(vehicle.statusChangedAt, now)}
        </Text>
      </Group>
      {speech !== null && (
        <Badge
          color={speechRequestColor(speech)}
          variant="filled"
          size="sm"
          className="dashboard-blink"
        >
          {speechRequestText(speech)}
        </Badge>
      )}
    </>
  );
  const className = `dashboard-vehicle dashboard-vehicle--${statusColor(vehicle.status)}`;
  const incidentNumber = vehicle.incidentNumber;
  return incidentNumber !== null ? (
    <UnstyledButton
      className={className}
      onClick={() => onOpenIncident(incidentNumber)}
      aria-label={`${vehicle.callSign}, ${statusText(vehicle.status)}, E ${incidentNumber} im Hauptfenster öffnen`}
    >
      {content}
    </UnstyledButton>
  ) : (
    <article
      className={className}
      aria-label={`${vehicle.callSign}, ${statusText(vehicle.status)}`}
    >
      {content}
    </article>
  );
}

function VehiclesWidget({
  settings,
  data,
  now,
  onOpenIncident,
}: WidgetContext & { settings: VehiclesSettings }) {
  const vehicles = vehiclesToShow(data.vehicles, settings);
  if (vehicles.length === 0) return <Empty>Keine Fahrzeuge.</Empty>;
  return (
    <div className={`dashboard-vehicles dashboard-vehicles--${settings.size}`}>
      {vehicles.map((v) => (
        <VehicleTile
          key={v.id}
          vehicle={v}
          now={now}
          onOpenIncident={onOpenIncident}
        />
      ))}
    </div>
  );
}

function StatusWidget({
  settings,
  data,
}: WidgetContext & { settings: StatusSettings }) {
  const { rows, speechRequests, total } = statusCounts(data.vehicles, settings);
  if (total === 0) return <Empty>Keine Fahrzeuge eingesetzt.</Empty>;
  return (
    <div className="dashboard-figures">
      {rows.map((row) => (
        <div
          key={row.status}
          className={`dashboard-figure dashboard-figure--${statusColor(row.status)}`}
          title={statusText(row.status)}
        >
          <span className="dashboard-figure__value">{row.vehicles}</span>
          <span className="dashboard-figure__label">Status {row.status}</span>
        </div>
      ))}
      {speechRequests > 0 && (
        <div className="dashboard-figure dashboard-figure--yellow dashboard-blink">
          <span className="dashboard-figure__value">{speechRequests}</span>
          <span className="dashboard-figure__label">Sprechwunsch</span>
        </div>
      )}
    </div>
  );
}

function IncidentRow({
  incident,
  now,
  onOpenIncident,
}: {
  incident: DashboardIncident;
  now: number;
  onOpenIncident: (number: number) => void;
}) {
  const closed = incident.closedAt !== null;
  const fresh = isNewIncident(incident, now);
  return (
    <Table.Tr
      className={`dashboard-incident${closed ? " dashboard-incident--closed" : ""}${fresh ? " dashboard-incident--new" : ""}`}
    >
      <Table.Td>
        <UnstyledButton
          onClick={() => onOpenIncident(incident.number)}
          aria-label={`E ${incident.number} im Hauptfenster öffnen`}
        >
          <Badge color={closed ? "gray" : "red"} variant="filled">
            E {incident.number}
          </Badge>
        </UnstyledButton>
      </Table.Td>
      <Table.Td>
        <Text fw={600} size="sm" lineClamp={1}>
          {incident.keyword ? `${incident.keyword} · ` : ""}
          {incident.title}
        </Text>
        {(incident.address || incident.sectionName) && (
          <Text size="xs" c="dimmed" lineClamp={1}>
            {[incident.address, incident.sectionName]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        )}
      </Table.Td>
      <Table.Td>
        <Text size="sm" lineClamp={2}>
          {incident.callSigns.join(", ") || "–"}
        </Text>
      </Table.Td>
      <Table.Td>
        {incident.patients > 0 && (
          <Badge variant="light" color="blue">
            P {incident.patients}
          </Badge>
        )}
      </Table.Td>
      <Table.Td>
        <Text size="sm" ta="right">
          {closed ? "erledigt" : formatAge(incident.reportedAt, now)}
        </Text>
      </Table.Td>
    </Table.Tr>
  );
}

function IncidentsWidget({
  settings,
  data,
  now,
  onOpenIncident,
}: WidgetContext & { settings: IncidentsSettings }) {
  const incidents = incidentsToShow(data.incidents, settings, now);
  if (incidents.length === 0) return <Empty>Keine offenen Einsätze.</Empty>;
  return (
    <Table className="dashboard-table" verticalSpacing={4}>
      <Table.Tbody>
        {incidents.map((i) => (
          <IncidentRow
            key={i.id}
            incident={i}
            now={now}
            onOpenIncident={onOpenIncident}
          />
        ))}
      </Table.Tbody>
    </Table>
  );
}

function StrengthWidget({
  settings,
  data,
}: WidgetContext & { settings: StrengthSettings }) {
  const { total, stations } = data.strength;
  return (
    <Stack gap="xs">
      <div className="dashboard-figure dashboard-figure--wide">
        <span className="dashboard-figure__value">
          <StrengthFigures counts={total} />
        </span>
        <span className="dashboard-figure__label">
          {totalPersonsOf(total)} Personen
          {total.additionalPersonnel > 0
            ? ` (+${total.additionalPersonnel} zusätzlich)`
            : ""}
          {total.oldestReportedAt
            ? ` · älteste Meldung ${berlinTimeOfDay(total.oldestReportedAt)}`
            : ""}
        </span>
      </div>
      {settings.stations && stations.length > 0 && (
        <Table className="dashboard-table" verticalSpacing={2}>
          <Table.Tbody>
            {stations.map((s) => (
              <Table.Tr key={s.name}>
                <Table.Td>
                  <Text size="sm">{s.name}</Text>
                </Table.Td>
                <Table.Td>
                  <Text size="sm" ff="monospace">
                    {s.latest ? <StrengthFigures counts={s.latest} /> : "–"}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Text size="xs" c="dimmed" ta="right">
                    {s.latest ? berlinTimeOfDay(s.latest.reportedAt) : ""}
                  </Text>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </Stack>
  );
}

function PatientsWidget({ data }: WidgetContext) {
  const { patients } = data;
  if (!patients) return <Empty>Keine Patientenzahlen.</Empty>;
  return (
    <div className="dashboard-figures">
      <div className="dashboard-figure dashboard-figure--blue">
        <span className="dashboard-figure__value">{patients.open}</span>
        <span className="dashboard-figure__label">in Versorgung</span>
      </div>
      <div className="dashboard-figure">
        <span className="dashboard-figure__value">{patients.total}</span>
        <span className="dashboard-figure__label">gesamt</span>
      </div>
      {patients.withoutIncident > 0 && (
        <div className="dashboard-figure">
          <span className="dashboard-figure__value">
            {patients.withoutIncident}
          </span>
          <span className="dashboard-figure__label">ohne Einsatz</span>
        </div>
      )}
    </div>
  );
}

function JournalWidget({
  settings,
  data,
}: WidgetContext & { settings: JournalSettings }) {
  const entries = journalToShow(data.journal, settings);
  if (entries.length === 0) return <Empty>Keine Einträge.</Empty>;
  return (
    <Stack gap={6}>
      {entries.map((e) => {
        const route = formatEntryRoute(e);
        return (
          <div
            key={e.id}
            className={`dashboard-entry${e.annulled ? " dashboard-entry--annulled" : ""}`}
          >
            <Text size="xs" c="dimmed">
              {berlinTimeOfDay(e.createdAt)} · {e.numberLabel}
              {route
                ? ` · ${[route.parties, route.channel].filter(Boolean).join(" · ")}`
                : ""}
            </Text>
            <Text size="sm" lineClamp={3}>
              {e.text}
            </Text>
          </div>
        );
      })}
    </Stack>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Dauer seit dem Beginn: „2:05 h“, ab einem Tag „1 d 3:05 h“. */
export function formatDuration(since: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const clock = `${hours % 24}:${pad(minutes % 60)} h`;
  return days > 0 ? `${days} d ${clock}` : clock;
}

function ClockWidget({ data, now }: WidgetContext) {
  const running = data.frameOperation.status === "active";
  return (
    <div className="dashboard-clock">
      {/* Server und Browser rendern einen Augenblick auseinander. */}
      <span className="dashboard-clock__time" suppressHydrationWarning>
        {new Intl.DateTimeFormat("de-DE", {
          timeZone: "Europe/Berlin",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }).format(now)}
      </span>
      <span className="dashboard-figure__label">
        {running
          ? `Einsatzdauer ${formatDuration(data.frameOperation.startedAt, now)}`
          : data.frameOperation.status === "planned"
            ? "in Vorbereitung"
            : "abgeschlossen"}
      </span>
    </div>
  );
}

function UhsWidget({
  settings,
  data,
}: WidgetContext & { settings: UhsSettings }) {
  const stations = data.uhs.filter(
    (u) => !settings.station || u.name === settings.station,
  );
  if (stations.length === 0) return <Empty>Keine UHS-Belegung.</Empty>;
  return (
    <Stack gap="sm">
      {stations.map((station) => (
        <section key={station.name} aria-label={station.name}>
          <Group gap={6} justify="space-between" wrap="nowrap">
            <Text fw={700} truncate>
              {station.name}
            </Text>
            <Text size="sm" c="dimmed">
              {uhsSummary(station)}
            </Text>
          </Group>
          <div className="dashboard-uhs">
            {station.entrance > 0 && (
              <div className="dashboard-uhs__section">
                <span>Eingang</span>
                <strong>{station.entrance}</strong>
              </div>
            )}
            {station.sections.map((section) => (
              <div
                key={section.name}
                className={`dashboard-uhs__section${isFull(section.count, section.places) ? " dashboard-uhs__section--full" : ""}`}
              >
                <span>{section.name}</span>
                <strong>{occupancyLabel(section.count, section.places)}</strong>
              </div>
            ))}
            {station.sections.length === 0 && station.entrance === 0 && (
              <Text size="sm" c="dimmed">
                {patientsLabel(station.patients)}
              </Text>
            )}
          </div>
        </section>
      ))}
    </Stack>
  );
}

function StagingWidget({
  settings,
  data,
  now,
}: WidgetContext & { settings: StagingSettings }) {
  const rooms = data.stagingRooms.filter(
    (r) => !settings.room || r.name === settings.room,
  );
  if (rooms.length === 0) return <Empty>Kein Bereitstellungsraum.</Empty>;
  const vehicleById = new Map(data.vehicles.map((v) => [v.id, v]));
  return (
    <Stack gap="sm">
      {rooms.map((room) => (
        <section key={room.name} aria-label={room.name}>
          <Group gap={6} justify="space-between" wrap="nowrap">
            <Text fw={700} truncate>
              {room.name}
            </Text>
            <Text size="sm" c="dimmed">
              {room.vehicles.length === 0
                ? "kein Fahrzeug"
                : `${room.vehicles.length} ${room.vehicles.length === 1 ? "Fahrzeug" : "Fahrzeuge"}`}
            </Text>
          </Group>
          {room.vehicles.length > 0 && (
            <Table className="dashboard-table" verticalSpacing={2}>
              <Table.Tbody>
                {room.vehicles.map(({ vehicleId, arrivedAt }) => {
                  const v = vehicleById.get(vehicleId);
                  if (!v) return null;
                  return (
                    <Table.Tr key={vehicleId}>
                      <Table.Td>
                        <span
                          className={`dashboard-fms dashboard-fms--${statusColor(v.status)}`}
                          title={statusText(v.status)}
                        >
                          {v.status}
                        </span>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" fw={600}>
                          {v.callSign}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {[v.vehicleType, v.organizationalUnitName]
                            .filter(Boolean)
                            .join(" · ")}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs" c="dimmed" ta="right">
                          seit {formatAge(arrivedAt, now)}
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          )}
        </section>
      ))}
    </Stack>
  );
}

function NoteWidget({
  settings,
  data,
  onSaveNote,
}: WidgetContext & { settings: NoteSettings }) {
  const [editing, setEditing] = useState(false);
  const text = data.note?.text ?? "";
  const canChange = onSaveNote && data.frameOperation.status !== "closed";
  return (
    <div className={`dashboard-note dashboard-note--${settings.size}`}>
      {canChange && (
        <ActionIcon
          variant="subtle"
          size="sm"
          className="dashboard-note__edit"
          aria-label="Notiz ändern"
          onClick={() => setEditing(true)}
        >
          <IconPencil size={16} />
        </ActionIcon>
      )}
      {text ? (
        <Text className="dashboard-note__text">{text}</Text>
      ) : (
        <Empty>Keine Notiz.</Empty>
      )}
      {editing && onSaveNote && (
        <NoteModal
          text={text}
          onSave={onSaveNote}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

function NoteModal({
  text,
  onSave,
  onClose,
}: {
  text: string;
  onSave: (text: string) => Promise<ActionResult>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(text);
  const saving = useActionRunner();
  return (
    <Modal opened onClose={onClose} title="Notiz ändern">
      <Stack>
        <Textarea
          label="Notiz"
          description="Für alle Dashboards dieses Rahmeneinsatzes, etwa Funkkanäle oder ein Lagehinweis. Jede Änderung steht im technischen Einsatzprotokoll."
          rows={6}
          maxLength={2000}
          value={draft}
          onChange={(e) => setDraft(e.currentTarget.value)}
          data-autofocus
        />
        <ErrorAlert
          error={saving.error}
          onClose={() => saving.setError(null)}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            loading={saving.busy}
            onClick={() =>
              void saving.run(async () => {
                const result = await onSave(draft);
                if (!result.error) onClose();
                return result;
              })
            }
          >
            Speichern
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
