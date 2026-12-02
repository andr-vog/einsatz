"use client";

import {
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  Stack,
  Table,
  Title,
} from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import type { SymbolComposition } from "@/map/composition";
import type { Crew } from "@/masterdata/master-data";
import { StrengthFigures } from "@/strength/StrengthFigures";
import type { VehicleFormValues } from "./actions";
import { type DeviceOption, type UnitOption, VehicleForm } from "./VehicleForm";

export interface VehicleItem {
  id: string;
  callSign: string;
  vehicleType: string;
  organizationalUnitId: string | null;
  defaultCrew: Crew;
  composition: SymbolComposition | null;
  traccarDeviceId: number | null;
  traccarDeviceName: string | null;
  active: boolean;
}

export interface VehiclesPanelProps {
  vehicles: VehicleItem[];
  units: UnitOption[];
  /** Die aktiven Fahrzeugarten aus den Stammdaten. */
  vehicleTypes: string[];
  /** Die Geräte aus Traccar; ohne eingerichtetes Traccar `null`. */
  traccarDevices: DeviceOption[] | null;
  onCreate: (values: VehicleFormValues) => Promise<ActionResult>;
  onUpdate: (id: string, values: VehicleFormValues) => Promise<ActionResult>;
  onSetActive: (id: string, active: boolean) => Promise<ActionResult>;
}

const deviceLabel = (vehicle: VehicleItem) =>
  vehicle.traccarDeviceId === null
    ? "–"
    : `${vehicle.traccarDeviceName} (ID ${vehicle.traccarDeviceId})`;

const formValues = (vehicle: VehicleItem): VehicleFormValues => ({
  callSign: vehicle.callSign,
  vehicleType: vehicle.vehicleType,
  organizationalUnitId: vehicle.organizationalUnitId,
  defaultCrew: vehicle.defaultCrew,
  composition: vehicle.composition,
  traccarDeviceId: vehicle.traccarDeviceId,
});

/** Fahrzeuge anlegen, ändern, deaktivieren und reaktivieren; löschen gibt es nicht. */
export function VehiclesPanel({
  vehicles,
  units,
  vehicleTypes,
  traccarDevices,
  onCreate,
  onUpdate,
  onSetActive,
}: VehiclesPanelProps) {
  const [showInactive, setShowInactive] = useState(false);
  // null: geschlossen; "new": anlegen; sonst das Fahrzeug, das bearbeitet wird.
  const [editing, setEditing] = useState<VehicleItem | "new" | null>(null);
  const toggle = useActionRunner();
  const unitName = new Map(units.map((u) => [u.id, u.name]));
  const shown = vehicles.filter((v) => v.active || showInactive);

  // Ein verknüpftes Gerät, das Traccar nicht (mehr) liefert, heißt wie gespeichert.
  const devicesFor = (vehicle: VehicleItem | null): DeviceOption[] | null => {
    if (!traccarDevices || !vehicle || vehicle.traccarDeviceId === null) {
      return traccarDevices;
    }
    if (traccarDevices.some((d) => d.id === vehicle.traccarDeviceId)) {
      return traccarDevices;
    }
    return [
      ...traccarDevices,
      { id: vehicle.traccarDeviceId, label: deviceLabel(vehicle) },
    ];
  };

  const current = editing === "new" ? null : editing;

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={3}>Fahrzeuge</Title>
        <Button onClick={() => setEditing("new")}>Fahrzeug anlegen</Button>
      </Group>
      <Checkbox
        label="Deaktivierte zeigen"
        checked={showInactive}
        onChange={(e) => setShowInactive(e.currentTarget.checked)}
      />
      <ErrorAlert error={toggle.error} onClose={() => toggle.setError(null)} />
      <Table.ScrollContainer minWidth={640}>
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Funkrufname</Table.Th>
              <Table.Th>Typ</Table.Th>
              <Table.Th>Gliederung</Table.Th>
              <Table.Th>Besatzung</Table.Th>
              <Table.Th>Traccar-Gerät</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {shown.map((vehicle) => (
              <Table.Tr key={vehicle.id}>
                <Table.Td>{vehicle.callSign}</Table.Td>
                <Table.Td>
                  {vehicle.vehicleType}{" "}
                  {!vehicle.active && (
                    <Badge color="gray" size="xs">
                      deaktiviert
                    </Badge>
                  )}
                </Table.Td>
                <Table.Td>
                  {(vehicle.organizationalUnitId &&
                    unitName.get(vehicle.organizationalUnitId)) ||
                    "–"}
                </Table.Td>
                <Table.Td>
                  <StrengthFigures counts={vehicle.defaultCrew} />
                </Table.Td>
                <Table.Td>{deviceLabel(vehicle)}</Table.Td>
                <Table.Td>
                  <Group gap="xs" justify="flex-end" wrap="nowrap">
                    <Button
                      size="xs"
                      variant="subtle"
                      onClick={() => setEditing(vehicle)}
                    >
                      Bearbeiten
                    </Button>
                    <Button
                      size="xs"
                      variant="subtle"
                      color={vehicle.active ? "red" : "blue"}
                      disabled={toggle.busy}
                      onClick={() =>
                        toggle.run(() =>
                          onSetActive(vehicle.id, !vehicle.active),
                        )
                      }
                    >
                      {vehicle.active ? "Deaktivieren" : "Reaktivieren"}
                    </Button>
                  </Group>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      <Modal
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "Fahrzeug anlegen" : "Fahrzeug bearbeiten"}
      >
        {editing !== null && (
          <VehicleForm
            initial={current && formValues(current)}
            units={units}
            vehicleTypes={vehicleTypes}
            traccarDevices={devicesFor(current)}
            submitLabel={editing === "new" ? "Anlegen" : "Speichern"}
            onSubmit={async (values) => {
              const result = current
                ? await onUpdate(current.id, values)
                : await onCreate(values);
              if (!result.error) setEditing(null);
              return result;
            }}
          />
        )}
      </Modal>
    </Stack>
  );
}
