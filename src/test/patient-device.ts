import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Db } from "@/server/db/db";
import { fileKeyStore } from "@/server/patient-records/key-store";
import {
  createHelperCode,
  createUhsCode,
  findPatientDevice,
  redeemPatientCode,
  unlockUhsDevice,
} from "@/server/patient-records/patient-devices";
import type { PatientContext } from "@/server/patient-records/records";
import { createStation } from "@/server/strength/stations";

/** Das Cookie eines UHS- oder Helfergeräts außerhalb der Produktion. */
export const PATIENT_COOKIE = "einsatz_patienten";

/** Ein Schlüsselspeicher in einem eigenen Verzeichnis für einen Test. */
export const testKeyStore = () =>
  fileKeyStore(mkdtempSync(join(tmpdir(), "einsatz-patient-keys-")));

/** Der Kontext des Patientenprotokolls im Test: eine Datenbank für beides. */
export const testPatientContext = (
  db: Db,
  keys = testKeyStore(),
): PatientContext => ({ db, pdb: db, keys });

/** Eine UHS im Rahmeneinsatz. */
export async function aUhs(
  db: Db,
  frameOperationId: string,
  name = "UHS 1",
): Promise<string> {
  const station = await createStation(db, {
    frameOperationId,
    name,
    kind: "uhs",
    author: "anna",
  });
  return station.id;
}

/**
 * Meldet ein UHS-Gerät an (PIN 4711) und entsperrt es, wenn `operator`
 * gegeben ist; liefert das Token für das Cookie.
 */
export async function signInUhsDevice(
  db: Db,
  stationId: string,
  operator: string | null = "Anna",
): Promise<string> {
  const { code } = await createUhsCode(db, { stationId, actor: "chef" });
  const { token } = await redeemPatientCode(db, { code, pin: "4711" });
  if (operator) {
    const device = await findPatientDevice(db, token);
    if (!device) throw new Error("kein Gerät");
    await unlockUhsDevice(db, { deviceId: device.id, pin: "4711", operator });
  }
  return token;
}

/** Meldet das Helfergerät von „Max Muster“ an; liefert das Token. */
export async function signInHelperDevice(
  db: Db,
  frameOperationId: string,
  vehicleId: string | null = null,
): Promise<string> {
  const { code } = await createHelperCode(db, {
    frameOperationId,
    stationId: null,
    vehicleId,
    actor: "chef",
  });
  return (await redeemPatientCode(db, { code, holderName: "Max Muster" }))
    .token;
}
