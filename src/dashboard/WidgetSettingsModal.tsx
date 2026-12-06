"use client";

import {
  Button,
  Checkbox,
  Group,
  Modal,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Text,
} from "@mantine/core";
import { useState } from "react";
import type { MapAdapterFactory } from "@/map/adapter";
import { FMS_STATES, type FmsStatus, fmsStatusText } from "@/vehicles/fms";
import { MapViewPicker, mapViewOf } from "./DashboardMapWidget";
import type { DashboardData } from "./data";
import { type SettingsOf, WIDGET_INFO, type Widget } from "./layout";

const ALL = "";

/** Die vorkommenden Werte einer Liste als Auswahl mit „Alle“ vorn. */
const choicesOf = (values: (string | null)[]) => [
  { value: ALL, label: "Alle" },
  ...[...new Set(values.filter((v): v is string => Boolean(v)))]
    .sort((a, b) => a.localeCompare(b, "de"))
    .map((v) => ({ value: v, label: v })),
];

function StatesField({
  value,
  onChange,
  hint,
}: {
  value: FmsStatus[];
  onChange: (states: FmsStatus[]) => void;
  hint: string;
}) {
  return (
    <Checkbox.Group
      label="Status"
      description={hint}
      value={value.map(String)}
      onChange={(v) =>
        onChange(FMS_STATES.filter((s) => v.includes(String(s))) as FmsStatus[])
      }
    >
      <Stack gap={4} mt={4}>
        {FMS_STATES.map((s) => (
          <Checkbox
            key={s}
            value={String(s)}
            label={`${s} – ${fmsStatusText(s)}`}
          />
        ))}
      </Stack>
    </Checkbox.Group>
  );
}

/**
 * Die Einstellungen eines Bausteins (⚙ im Bearbeiten-Modus). Gespeichert
 * wird erst mit dem Dashboard („Fertig“).
 */
export function WidgetSettingsModal({
  widget,
  data,
  onSave,
  onClose,
  mapFactory,
}: {
  widget: Widget;
  data: DashboardData;
  onSave: (settings: Widget["settings"]) => void;
  onClose: () => void;
  /** Für Tests: eine Karte ohne Leaflet. */
  mapFactory?: MapAdapterFactory;
}) {
  const [settings, setSettings] = useState<Widget["settings"]>(widget.settings);
  const set = (patch: object) =>
    setSettings((current) => ({ ...current, ...patch }) as Widget["settings"]);
  const info = WIDGET_INFO[widget.kind];

  let fields: React.ReactNode;
  switch (widget.kind) {
    case "fahrzeuge": {
      const s = settings as SettingsOf["fahrzeuge"];
      fields = (
        <>
          <SegmentedControl
            aria-label="Welche Fahrzeuge"
            value={s.show}
            onChange={(show) => set({ show })}
            data={[
              { value: "alle", label: "Alle" },
              { value: "pool", label: "Pool" },
              { value: "einsatz", label: "Im Einsatz" },
            ]}
          />
          <Select
            label="Gliederung"
            data={choicesOf(data.vehicles.map((v) => v.organizationalUnitName))}
            value={s.organizationalUnit}
            onChange={(v) => set({ organizationalUnit: v ?? ALL })}
            allowDeselect={false}
          />
          <Select
            label="Fahrzeugart"
            data={choicesOf(data.vehicles.map((v) => v.vehicleType))}
            value={s.vehicleType}
            onChange={(v) => set({ vehicleType: v ?? ALL })}
            allowDeselect={false}
          />
          <StatesField
            value={s.states}
            onChange={(states) => set({ states })}
            hint="Keiner gewählt heißt alle."
          />
          <Select
            label="Sortierung"
            data={[
              { value: "status", label: "Nach Status, Sprechwünsche zuerst" },
              { value: "funkrufname", label: "Nach Funkrufname" },
            ]}
            value={s.sort}
            onChange={(v) => set({ sort: v ?? "status" })}
            allowDeselect={false}
          />
          <SegmentedControl
            aria-label="Kachelgröße"
            value={s.size}
            onChange={(size) => set({ size })}
            data={[
              { value: "klein", label: "Klein" },
              { value: "normal", label: "Normal" },
              { value: "gross", label: "Groß" },
            ]}
          />
        </>
      );
      break;
    }
    case "statusuebersicht": {
      const s = settings as SettingsOf["statusuebersicht"];
      fields = (
        <StatesField
          value={s.states}
          onChange={(states) => set({ states })}
          hint="Keiner gewählt heißt jeder, der vorkommt."
        />
      );
      break;
    }
    case "einsaetze": {
      const s = settings as SettingsOf["einsaetze"];
      fields = (
        <>
          <NumberInput
            label="Abgeschlossene der letzten Stunden zeigen"
            description="0 heißt nur offene Einsätze."
            min={0}
            max={72}
            allowDecimal={false}
            value={s.closedHours}
            onChange={(v) =>
              set({ closedHours: typeof v === "number" ? v : 0 })
            }
          />
          <Select
            label="Abschnitt"
            data={choicesOf(data.incidents.map((i) => i.sectionName))}
            value={s.section}
            onChange={(v) => set({ section: v ?? ALL })}
            allowDeselect={false}
          />
        </>
      );
      break;
    }
    case "staerke": {
      const s = settings as SettingsOf["staerke"];
      fields = (
        <Checkbox
          label="Unter der Summe die Stellen zeigen"
          checked={s.stations}
          onChange={(e) => set({ stations: e.currentTarget.checked })}
        />
      );
      break;
    }
    case "etb": {
      const s = settings as SettingsOf["etb"];
      fields = (
        <>
          <NumberInput
            label="Anzahl Einträge"
            min={1}
            max={100}
            allowDecimal={false}
            value={s.count}
            onChange={(v) => set({ count: typeof v === "number" ? v : 15 })}
          />
          <SegmentedControl
            aria-label="Welche Einträge"
            value={s.show}
            onChange={(show) => set({ show })}
            data={[
              { value: "alle", label: "Alle" },
              { value: "manuell", label: "Von Hand" },
              { value: "funk", label: "Funk" },
            ]}
          />
        </>
      );
      break;
    }
    case "uhs": {
      const s = settings as SettingsOf["uhs"];
      fields = (
        <Select
          label="UHS"
          data={choicesOf(data.uhs.map((u) => u.name))}
          value={s.station}
          onChange={(v) => set({ station: v ?? ALL })}
          allowDeselect={false}
        />
      );
      break;
    }
    case "bereitstellung": {
      const s = settings as SettingsOf["bereitstellung"];
      fields = (
        <Select
          label="Bereitstellungsraum"
          data={choicesOf(data.stagingRooms.map((r) => r.name))}
          value={s.room}
          onChange={(v) => set({ room: v ?? ALL })}
          allowDeselect={false}
        />
      );
      break;
    }
    case "notiz": {
      const s = settings as SettingsOf["notiz"];
      fields = (
        <>
          <SegmentedControl
            aria-label="Schriftgröße"
            value={s.size}
            onChange={(size) => set({ size })}
            data={[
              { value: "klein", label: "Klein" },
              { value: "normal", label: "Normal" },
              { value: "gross", label: "Groß" },
            ]}
          />
          <Text size="sm" c="dimmed">
            Den Text ändern Admin und Führung am Baustein selbst (Stift); er
            gilt für alle Dashboards dieses Rahmeneinsatzes.
          </Text>
        </>
      );
      break;
    }
    case "lagekarte": {
      const s = settings as SettingsOf["lagekarte"];
      fields = (
        <>
          <SegmentedControl
            aria-label="Ausschnitt"
            value={s.view ? "fest" : "standard"}
            onChange={(choice) =>
              set({
                view:
                  choice === "fest"
                    ? mapViewOf({ ...s, view: null }, data.map)
                    : null,
              })
            }
            data={[
              { value: "standard", label: "Standardausschnitt" },
              { value: "fest", label: "Fester Ausschnitt" },
            ]}
          />
          {s.view && (
            <>
              <Text size="sm" c="dimmed">
                Den Ausschnitt in der Karte einstellen; so steht er im Baustein.
              </Text>
              <MapViewPicker
                data={data}
                value={s.view}
                onChange={(view) => set({ view })}
                factory={mapFactory}
              />
            </>
          )}
          <Checkbox
            label="Bereiche zeigen"
            checked={s.areas}
            onChange={(e) => set({ areas: e.currentTarget.checked })}
          />
          <Checkbox
            label="KML-Ebenen und Bild-Overlays zeigen"
            checked={s.overlays}
            onChange={(e) => set({ overlays: e.currentTarget.checked })}
          />
        </>
      );
      break;
    }
    default:
      fields = <Text c="dimmed">Dieser Baustein hat keine Einstellungen.</Text>;
  }

  return (
    <Modal opened onClose={onClose} title={`${info.label} einstellen`}>
      <Stack>
        {fields}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            onClick={() => {
              onSave(settings);
              onClose();
            }}
          >
            Übernehmen
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
