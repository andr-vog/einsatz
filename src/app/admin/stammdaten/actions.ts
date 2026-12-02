"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { requireRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { publishAllFrameOperationsChanged } from "@/server/events/frame-operation-events";
import {
  createOrganizationalUnit,
  type OrganizationalUnitInput,
  setOrganizationalUnitActive,
  updateOrganizationalUnit,
} from "@/server/masterdata/organizational-units";
import {
  createVehicleType,
  setVehicleTypeActive,
  updateVehicleType,
  type VehicleTypeInput,
} from "@/server/masterdata/vehicle-types";
import {
  createVehicle,
  listVehicles,
  setVehicleActive,
  updateVehicle,
  type VehicleInput,
} from "@/server/masterdata/vehicles";
import { traccar } from "@/server/traccar/traccar";
import { assertObject, ValidationError } from "@/server/validation";

const MASTER_DATA_PATH = "/admin/stammdaten";

/** Ein Fahrzeug, wie das Formular es schickt: das Traccar-Gerät nur als ID. */
export type VehicleFormValues = Omit<VehicleInput, "traccarDevice"> & {
  traccarDeviceId: number | null;
};

async function guarded(
  fn: (actor: string) => Promise<unknown>,
): Promise<ActionResult> {
  const admin = await requireRight("stammdaten-pflegen");
  try {
    await fn(admin.username);
    revalidatePath(MASTER_DATA_PATH);
    // Offene Lageansichten laden neu: ein neues oder geändertes Fahrzeug steht
    // ohne Neuladen in „Fahrzeug einsetzen“ (Spezifikation 17).
    publishAllFrameOperationsChanged();
    return {};
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

/**
 * Den Gerätenamen holt der Server selbst bei Traccar. Ein schon verknüpftes
 * Gerät behält seinen Namen, auch wenn Traccar gerade nicht erreichbar ist.
 */
async function toVehicleInput(
  values: VehicleFormValues,
  current: {
    traccarDeviceId: number | null;
    traccarDeviceName: string | null;
  } | null,
): Promise<VehicleInput> {
  assertObject(values, "Ungültiges Fahrzeug.");
  const { traccarDeviceId, ...rest } = values;
  if (traccarDeviceId === null) return { ...rest, traccarDevice: null };
  if (
    typeof traccarDeviceId !== "number" ||
    !Number.isSafeInteger(traccarDeviceId) ||
    traccarDeviceId <= 0
  ) {
    throw new ValidationError("Ungültiges Traccar-Gerät.");
  }
  if (
    current?.traccarDeviceId === traccarDeviceId &&
    current.traccarDeviceName
  ) {
    return {
      ...rest,
      traccarDevice: { id: traccarDeviceId, name: current.traccarDeviceName },
    };
  }
  const runtime = traccar();
  if (!runtime) throw new ValidationError("Traccar ist nicht eingerichtet.");
  let devices: { id: number; name: string }[];
  try {
    devices = await runtime.client.devices();
  } catch (error) {
    console.error("Traccar-Geräte nicht abrufbar:", error);
    throw new ValidationError("Traccar ist nicht erreichbar.");
  }
  const device = devices.find((d) => d.id === traccarDeviceId);
  if (!device) throw new ValidationError("Traccar-Gerät nicht gefunden.");
  return { ...rest, traccarDevice: { id: device.id, name: device.name } };
}

export async function createVehicleAction(
  values: VehicleFormValues,
): Promise<ActionResult> {
  return guarded(async (actor) =>
    createVehicle(getDb(), await toVehicleInput(values, null), actor),
  );
}

export async function updateVehicleAction(
  id: string,
  values: VehicleFormValues,
): Promise<ActionResult> {
  return guarded(async (actor) => {
    const db = getDb();
    const current = (await listVehicles(db)).find((v) => v.id === id) ?? null;
    await updateVehicle(db, id, await toVehicleInput(values, current), actor);
  });
}

export async function setVehicleActiveAction(
  id: string,
  active: boolean,
): Promise<ActionResult> {
  return guarded((actor) => setVehicleActive(getDb(), id, active, actor));
}

export async function createOrganizationalUnitAction(
  input: OrganizationalUnitInput,
): Promise<ActionResult> {
  return guarded((actor) => createOrganizationalUnit(getDb(), input, actor));
}

export async function updateOrganizationalUnitAction(
  id: string,
  input: OrganizationalUnitInput,
): Promise<ActionResult> {
  return guarded((actor) =>
    updateOrganizationalUnit(getDb(), id, input, actor),
  );
}

export async function setOrganizationalUnitActiveAction(
  id: string,
  active: boolean,
): Promise<ActionResult> {
  return guarded((actor) =>
    setOrganizationalUnitActive(getDb(), id, active, actor),
  );
}

export async function createVehicleTypeAction(
  input: VehicleTypeInput,
): Promise<ActionResult> {
  return guarded((actor) => createVehicleType(getDb(), input, actor));
}

export async function updateVehicleTypeAction(
  id: string,
  input: VehicleTypeInput,
): Promise<ActionResult> {
  return guarded((actor) => updateVehicleType(getDb(), id, input, actor));
}

export async function setVehicleTypeActiveAction(
  id: string,
  active: boolean,
): Promise<ActionResult> {
  return guarded((actor) => setVehicleTypeActive(getDb(), id, active, actor));
}
