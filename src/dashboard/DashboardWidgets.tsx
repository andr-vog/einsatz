"use client";

import {
  Badge,
  Group,
  Stack,
  Table,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { formatEntryRoute } from "@/journal/entry-route";
import { StrengthFigures } from "@/strength/StrengthFigures";
import { berlinTimeOfDay, totalPersonsOf } from "@/strength/strength";
import {
  fmsStatusColor,
  fmsStatusText,
  isFmsStatus,
  isSpeechRequest,
  speechRequestColor,
  speechRequestText,
} from "@/vehicles/fms";
import type {
  DashboardData,
  DashboardIncident,
  DashboardVehicle,
} from "./data";
import type {
  IncidentsSettings,
  JournalSettings,
  StatusSettings,
  StrengthSettings,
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
      <span className="dashboard-clock__time">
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
