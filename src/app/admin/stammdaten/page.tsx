import { Alert, Container, Stack, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { requireRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { listOrganizationalUnits } from "@/server/masterdata/organizational-units";
import { listVehicles } from "@/server/masterdata/vehicles";
import { traccar } from "@/server/traccar/traccar";
import {
  createOrganizationalUnitAction,
  createVehicleAction,
  setOrganizationalUnitActiveAction,
  setVehicleActiveAction,
  updateOrganizationalUnitAction,
  updateVehicleAction,
} from "./actions";
import { OrganizationalUnitsPanel } from "./OrganizationalUnitsPanel";
import type { DeviceOption } from "./VehicleForm";
import { VehiclesPanel } from "./VehiclesPanel";

/** Die Geräte aus Traccar; `null` ohne Traccar, leer und mit Hinweis, wenn es nicht antwortet. */
async function traccarDevices(): Promise<{
  devices: DeviceOption[] | null;
  unreachable: boolean;
}> {
  const runtime = traccar();
  if (!runtime) return { devices: null, unreachable: false };
  try {
    const devices = await runtime.client.devices();
    return {
      devices: devices.map((d) => ({
        id: d.id,
        label: `${d.name} (ID ${d.id})`,
      })),
      unreachable: false,
    };
  } catch (error) {
    console.error("Traccar-Geräte nicht abrufbar:", error);
    return { devices: [], unreachable: true };
  }
}

export default async function MasterDataPage() {
  await requireRight("stammdaten-pflegen");
  const db = getDb();
  const units = await listOrganizationalUnits(db);
  const vehicles = await listVehicles(db);
  const { devices, unreachable } = await traccarDevices();

  return (
    <Container size="lg" py="lg">
      <Stack gap="xl">
        <Stack gap="xs">
          <BackLink href="/rahmeneinsaetze" label="Rahmeneinsätze" />
          <Title order={2}>Stammdaten</Title>
        </Stack>
        {unreachable && (
          <Alert color="yellow" title="Traccar">
            Traccar ist nicht erreichbar; die Geräteliste fehlt.
          </Alert>
        )}
        <VehiclesPanel
          vehicles={vehicles}
          units={units}
          traccarDevices={devices}
          onCreate={createVehicleAction}
          onUpdate={updateVehicleAction}
          onSetActive={setVehicleActiveAction}
        />
        <OrganizationalUnitsPanel
          units={units}
          onCreate={createOrganizationalUnitAction}
          onUpdate={updateOrganizationalUnitAction}
          onSetActive={setOrganizationalUnitActiveAction}
        />
      </Stack>
    </Container>
  );
}
