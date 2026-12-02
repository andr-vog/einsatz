import { Alert, Container, Stack, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { mapTileConfig } from "@/map/tiles";
import { requireRight } from "@/server/auth/current-user";
import { hasRight } from "@/server/auth/permissions";
import { getDb } from "@/server/db/pg";
import { listOrganizationalUnits } from "@/server/masterdata/organizational-units";
import { listVehicleTypes } from "@/server/masterdata/vehicle-types";
import { listVehicles } from "@/server/masterdata/vehicles";
import { readOrganizationDefaultView } from "@/server/settings/app-settings";
import { traccar } from "@/server/traccar/traccar";
import {
  createOrganizationalUnitAction,
  createVehicleAction,
  createVehicleTypeAction,
  setOrganizationalUnitActiveAction,
  setVehicleActiveAction,
  setVehicleTypeActiveAction,
  updateOrganizationalUnitAction,
  updateVehicleAction,
  updateVehicleTypeAction,
} from "./actions";
import { DefaultViewPanel } from "./DefaultViewPanel";
import { setOrganizationDefaultViewAction } from "./default-view-actions";
import { OrganizationalUnitsPanel } from "./OrganizationalUnitsPanel";
import type { DeviceOption } from "./VehicleForm";
import { VehiclesPanel } from "./VehiclesPanel";
import { VehicleTypesPanel } from "./VehicleTypesPanel";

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
  const user = await requireRight("stammdaten-pflegen");
  const db = getDb();
  // Der Standardausschnitt der Organisation ist eine Einstellung: nur für Admins.
  const defaultView = hasRight(user.role, "einstellungen-ändern")
    ? { view: await readOrganizationDefaultView(db), ...mapTileConfig() }
    : null;
  const units = await listOrganizationalUnits(db);
  const vehicles = await listVehicles(db);
  const vehicleTypes = await listVehicleTypes(db);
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
          vehicleTypes={vehicleTypes.filter((t) => t.active).map((t) => t.name)}
          traccarDevices={devices}
          onCreate={createVehicleAction}
          onUpdate={updateVehicleAction}
          onSetActive={setVehicleActiveAction}
        />
        <VehicleTypesPanel
          types={vehicleTypes}
          onCreate={createVehicleTypeAction}
          onUpdate={updateVehicleTypeAction}
          onSetActive={setVehicleTypeActiveAction}
        />
        <OrganizationalUnitsPanel
          units={units}
          onCreate={createOrganizationalUnitAction}
          onUpdate={updateOrganizationalUnitAction}
          onSetActive={setOrganizationalUnitActiveAction}
        />
        {defaultView && (
          <DefaultViewPanel
            defaultView={defaultView.view}
            tileUrl={defaultView.tileUrl}
            attribution={defaultView.attribution}
            onSave={setOrganizationDefaultViewAction}
          />
        )}
      </Stack>
    </Container>
  );
}
