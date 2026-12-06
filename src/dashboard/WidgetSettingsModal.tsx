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
import { FMS_STATES, type FmsStatus, fmsStatusText } from "@/vehicles/fms";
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
}: {
  widget: Widget;
  data: DashboardData;
  onSave: (settings: Widget["settings"]) => void;
  onClose: () => void;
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
