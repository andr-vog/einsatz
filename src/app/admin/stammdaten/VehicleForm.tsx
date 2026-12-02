"use client";

import {
  Button,
  Group,
  Image,
  Modal,
  NumberInput,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import { AdvancedSymbolForm } from "@/map/AdvancedSymbolForm";
import type { SymbolComposition } from "@/map/composition";
import { hasTacticalSign, renderSymbolDataUrl } from "@/map/tactical-symbol";
import type { Crew } from "@/masterdata/master-data";
import type { VehicleFormValues } from "./actions";

export interface UnitOption {
  id: string;
  name: string;
  active: boolean;
}

export interface DeviceOption {
  id: number;
  label: string;
}

export interface VehicleFormProps {
  initial: VehicleFormValues | null;
  units: UnitOption[];
  /** Die aktiven Fahrzeugarten aus den Stammdaten. */
  vehicleTypes: string[];
  /** Die Geräte aus Traccar; ohne eingerichtetes Traccar `null`. */
  traccarDevices: DeviceOption[] | null;
  submitLabel: string;
  onSubmit: (values: VehicleFormValues) => Promise<ActionResult>;
}

const NO_CREW: Crew = { leaders: 0, subLeaders: 0, crew: 0 };

const CREW_FIELDS = [
  ["leaders", "F"],
  ["subLeaders", "UF"],
  ["crew", "E"],
] as const;

/** Anlegen und Ändern eines Fahrzeugs; schließt nicht selbst, das tut der Aufrufer nach Erfolg. */
export function VehicleForm({
  initial,
  units,
  vehicleTypes,
  traccarDevices,
  submitLabel,
  onSubmit,
}: VehicleFormProps) {
  const [callSign, setCallSign] = useState(initial?.callSign ?? "");
  const [vehicleType, setVehicleType] = useState(
    initial?.vehicleType ??
      (vehicleTypes.includes("RTW") ? "RTW" : (vehicleTypes[0] ?? "")),
  );
  // Eine inzwischen deaktivierte Art behält das Fahrzeug, bis sie geändert wird.
  const typeOptions = vehicleTypes.map((t) => ({ value: t, label: t }));
  if (initial && !vehicleTypes.includes(initial.vehicleType)) {
    typeOptions.push({
      value: initial.vehicleType,
      label: `${initial.vehicleType} (deaktiviert)`,
    });
  }
  const [unitId, setUnitId] = useState(initial?.organizationalUnitId ?? null);
  const [defaultCrew, setDefaultCrew] = useState<Crew>(
    initial?.defaultCrew ?? NO_CREW,
  );
  const [composition, setComposition] = useState<SymbolComposition | null>(
    initial?.composition ?? null,
  );
  const [deviceId, setDeviceId] = useState(initial?.traccarDeviceId ?? null);
  const [composing, setComposing] = useState(false);
  const submit = useActionRunner();

  const unitOptions = units
    .filter((u) => u.active || u.id === initial?.organizationalUnitId)
    .map((u) => ({
      value: u.id,
      label: u.active ? u.name : `${u.name} (deaktiviert)`,
    }));
  const deviceOptions = (traccarDevices ?? []).map((d) => ({
    value: String(d.id),
    label: d.label,
  }));
  if (
    deviceId !== null &&
    !deviceOptions.some((o) => o.value === String(deviceId))
  ) {
    deviceOptions.push({
      value: String(deviceId),
      label: `ID ${deviceId} (in Traccar nicht gefunden)`,
    });
  }

  const send = () =>
    submit.run(() =>
      onSubmit({
        callSign,
        vehicleType,
        organizationalUnitId: unitId,
        defaultCrew,
        composition,
        traccarDeviceId: deviceId,
      }),
    );

  return (
    <Stack>
      <TextInput
        label="Funkrufname"
        value={callSign}
        onChange={(e) => setCallSign(e.currentTarget.value)}
        required
      />
      <Select
        label="Typ"
        data={typeOptions}
        value={vehicleType}
        onChange={(value) => value && setVehicleType(value)}
        allowDeselect={false}
        comboboxProps={{ withinPortal: false }}
      />
      <Select
        label="Gliederung"
        placeholder="keine"
        data={unitOptions}
        value={unitId}
        onChange={setUnitId}
        clearable
        comboboxProps={{ withinPortal: false }}
      />
      <Group grow>
        {CREW_FIELDS.map(([key, label]) => (
          <NumberInput
            key={key}
            label={label}
            min={0}
            max={99}
            allowDecimal={false}
            allowNegative={false}
            value={defaultCrew[key]}
            onChange={(value) =>
              setDefaultCrew((c) => ({
                ...c,
                [key]: typeof value === "number" ? value : 0,
              }))
            }
          />
        ))}
      </Group>
      <Group>
        {composition && (
          <Image
            alt="Taktisches Zeichen"
            src={renderSymbolDataUrl(composition) ?? undefined}
            w={40}
            h={40}
          />
        )}
        <Button variant="light" onClick={() => setComposing(true)}>
          Taktisches Zeichen festlegen
        </Button>
        {composition && (
          <Button
            variant="subtle"
            color="gray"
            onClick={() => setComposition(null)}
          >
            Zeichen entfernen
          </Button>
        )}
      </Group>
      {traccarDevices ? (
        <Select
          label="Traccar-Gerät"
          placeholder="keins"
          data={deviceOptions}
          value={deviceId === null ? null : String(deviceId)}
          onChange={(value) =>
            setDeviceId(value === null ? null : Number(value))
          }
          clearable
          searchable
          nothingFoundMessage="Kein Gerät gefunden"
          comboboxProps={{ withinPortal: false }}
        />
      ) : (
        <Text size="sm" c="dimmed">
          Traccar ist nicht eingerichtet.
        </Text>
      )}
      <ErrorAlert error={submit.error} onClose={() => submit.setError(null)} />
      <Group justify="flex-end">
        <Button loading={submit.busy} onClick={send}>
          {submitLabel}
        </Button>
      </Group>
      <Modal
        stackId="taktisches-zeichen"
        opened={composing}
        onClose={() => setComposing(false)}
        title="Taktisches Zeichen"
      >
        <AdvancedSymbolForm
          initial={composition ?? undefined}
          submitLabel="Übernehmen"
          onSubmit={(value) => {
            // Ohne taktisches Zeichen hat das Fahrzeug eben keines.
            setComposition(hasTacticalSign(value) ? value : null);
            setComposing(false);
          }}
        />
      </Modal>
    </Stack>
  );
}
