import "server-only";
import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import {
  currentSessionToken,
  getCurrentUser,
  isUserActivity,
  knownDeviceToken,
} from "@/server/auth/current-user";
import { sessionHasSecondFactor } from "@/server/auth/sessions";
import { getDb } from "@/server/db/pg";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { listStations } from "@/server/strength/stations";
import { patientKeyStore } from "./key-store";
import { getPatientDb, patientRecordsEnabled } from "./patient-db";
import {
  accountPatientDevice,
  findPatientDevice,
  type PatientDevice,
  type TabletOperator,
  tabletOperators,
  tabletPatientDevice,
} from "./patient-devices";
import { deviceIncidents, type PatientContext } from "./records";

/**
 * Wie lange der Browser das Cookie behält. Gültig ist die Sitzung bis zum
 * Abmelden, zum Abschluss oder bis sie zu lange unbenutzt war.
 */
const PATIENT_COOKIE_MAX_AGE_S = 60 * 60 * 24 * 7;

/**
 * Das Cookie eines UHS- oder Helfergeräts: nur unter /patienten, getrennt von
 * der Sitzung eines Nutzers und vom Raumgerät. In Produktion `__Secure-…`.
 */
function patientCookie() {
  const secure = process.env.NODE_ENV === "production";
  return {
    name: secure ? "__Secure-einsatz_patienten" : "einsatz_patienten",
    attributes: {
      httpOnly: true,
      sameSite: "strict",
      secure,
      path: "/patienten",
    } as const,
  };
}

/** Setzt das Cookie des Geräts nach dem Einlösen eines Codes. */
export async function setPatientCookie(token: string): Promise<void> {
  const { name, attributes } = patientCookie();
  (await cookies()).set(name, token, {
    ...attributes,
    maxAge: PATIENT_COOKIE_MAX_AGE_S,
  });
}

/** Entfernt das Cookie, wenn sich das Gerät selbst abmeldet. */
export async function clearPatientCookie(): Promise<void> {
  const { name, attributes } = patientCookie();
  (await cookies()).delete({ name, ...attributes });
}

/** Das Sitzungs-Token des Geräts dieser Anfrage, falls ein Cookie da ist. */
export async function patientDeviceToken(): Promise<string | undefined> {
  return (await cookies()).get(patientCookie().name)?.value;
}

/**
 * Das Gerät dieser Anfrage, oder null: ein angemeldetes UHS-Gerät (Cookie),
 * sonst das Gerät am Konto des angemeldeten Nutzers, wenn er auf ein
 * Fahrzeug, einen Trupp oder in eine UHS eingeteilt ist (Spezifikation 24);
 * als UHS-Leitung nur in einer Sitzung mit zweitem Faktor; für ein
 * Funktionskonto sein UHS-Tablet (Spezifikation 24, Etappe 3b). Als Benutzung
 * zählt wie bei Nutzern eine Action oder eine aufgerufene Seite, nicht das
 * automatische Neuladen nach Änderungen.
 */
export async function currentPatientDevice(): Promise<PatientDevice | null> {
  const token = await patientDeviceToken();
  if (token) {
    const device = await findPatientDevice(getDb(), token, new Date(), {
      use: isUserActivity(await headers()),
    });
    if (device) return device;
  }
  const user = await getCurrentUser();
  if (!user) return null;
  // UHS-Tablet als Funktionskonto: nur mit dem zweiten Faktor des Geräts
  // (Passkey); die PIN sagt nur, wer gerade bedient.
  if (user.role === "funktion") {
    if (!(await sessionMaySeePatients())) return null;
    return tabletPatientDevice(getDb(), user.id);
  }
  const own = await accountPatientDevice(getDb(), user.id);
  // UHS-Leitung: erst nach dem Schritt nach oben zum zweiten Faktor.
  if (own?.needsSecondFactor && !(await sessionMaySeePatients())) return null;
  return own;
}

/** Beide Verbindungen und die Schlüssel des Patientenprotokolls. */
export function patientContext(): PatientContext {
  return { db: getDb(), pdb: getPatientDb(), keys: patientKeyStore() };
}

/**
 * Das Gerät eines Nutzers im Lesezugriffs-Protokoll: „Browser“ mit den
 * ersten Zeichen eines Hashes seines Gerätetokens, ohne das Token selbst.
 */
export async function browserLabel(): Promise<string> {
  const token = await knownDeviceToken();
  if (!token) return "Browser";
  return `Browser ${createHash("sha256").update(token).digest("hex").slice(0, 8)}`;
}

/**
 * Was ein UHS- oder Helfergerät um jede Seite braucht: sein Gerät, den
 * Namen des Rahmeneinsatzes und die offenen Einsätze, die es verknüpfen darf
 * (ein Helfergerät nur den seines Fahrzeugs), nur mit Nummer, Stichwort und
 * Adresse. Null ohne angemeldetes Gerät.
 */
export async function patientDevicePage(): Promise<{
  device: PatientDevice;
  frameOperationName: string;
  incidents: { id: string; label: string; address: string | null }[];
  stations: { id: string; name: string }[];
  /** UHS-Tablet: wer es entsperren darf. */
  operators?: TabletOperator[];
} | null> {
  if (!patientRecordsEnabled()) return null;
  const device = await currentPatientDevice();
  if (!device) return null;
  const db = getDb();
  const frameOperation = await getFrameOperation(db, device.frameOperationId);
  if (!frameOperation) return null;
  const incidents = (await deviceIncidents(db, device)).map((i) => ({
    id: i.id,
    label: `E ${i.number}${i.keyword ? ` ${i.keyword}` : ""}`,
    address: i.address,
  }));
  const stations = (await listStations(db, device.frameOperationId))
    .filter((s) => s.kind === "uhs")
    .map((s) => ({ id: s.id, name: s.name }));
  return {
    device,
    frameOperationName: frameOperation.name,
    incidents,
    stations,
    operators: device.tablet ? await tabletOperators(db, device) : undefined,
  };
}

/**
 * Ob die Sitzung dieser Anfrage mit zweitem Faktor entstand: Nur dann kommt
 * ein Nutzer an Patientenprotokolle (Voraussetzung 10).
 */
export async function sessionMaySeePatients(): Promise<boolean> {
  const token = await currentSessionToken();
  return token ? sessionHasSecondFactor(getDb(), token) : false;
}
