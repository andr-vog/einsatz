import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Queryable } from "@/server/db/db";
import { getDb } from "@/server/db/pg";
import { allocationOf } from "@/server/devices/device-allocations";
import {
  deviceTokenOrNew,
  KNOWN_DEVICE_TTL_MS,
  rememberDevice,
} from "./known-devices";
import { completeLogin, type LoginMethod } from "./login";
import { CHALLENGE_TTL_MS, type ChallengePurpose } from "./login-challenges";
import {
  frameOperationIdsLedBy,
  hasRight,
  mayInFrameOperation,
  type Right,
  seesAllFrameOperations,
  wasLeadingAtClose,
} from "./permissions";
import {
  deleteSession,
  findUserBySessionToken,
  recordSessionUse,
  sessionEnd,
} from "./sessions";
import type { AuthenticatedUser } from "./users";

/** Setzt das Session-Cookie mit den festen Sicherheitsflags. */
export async function setSessionCookie(
  token: string,
  expiresAt: Date,
): Promise<void> {
  const { name, attributes } = sessionCookie();
  (await cookies()).set(name, token, { ...attributes, expires: expiresAt });
}

/** Entfernt das Session-Cookie (Abmelden). */
export async function clearSessionCookie(): Promise<void> {
  // Ohne dieselben Flags verwirft der Browser das Löschen eines __Host-Cookies.
  const { name, attributes } = sessionCookie();
  (await cookies()).delete({ name, ...attributes });
}

/**
 * Das Cookie der Vor-Anmeldung (zweiter Faktor oder Einrichtung): nur unter
 * /login, nur von dieser Seite aus, so lange wie die Vor-Anmeldung gilt. In
 * Produktion heißt es `__Secure-…`: Der Browser nimmt es dann nur über HTTPS
 * an, auch nicht von einer Subdomain ohne Secure. `__Host-` ginge nur mit
 * `path=/`.
 */
function loginChallengeCookie() {
  const secure = process.env.NODE_ENV === "production";
  return {
    name: secure ? "__Secure-einsatz_login" : "einsatz_login",
    attributes: {
      httpOnly: true,
      sameSite: "strict",
      secure,
      path: "/login",
    } as const,
  };
}

/** Setzt das Cookie, so lange gültig wie die Vor-Anmeldung zu diesem Zweck. */
export async function setLoginChallengeCookie(
  token: string,
  purpose: ChallengePurpose,
): Promise<void> {
  const { name, attributes } = loginChallengeCookie();
  (await cookies()).set(name, token, {
    ...attributes,
    maxAge: CHALLENGE_TTL_MS[purpose] / 1000,
  });
}

export async function loginChallengeToken(): Promise<string | undefined> {
  return (await cookies()).get(loginChallengeCookie().name)?.value;
}

export async function clearLoginChallengeCookie(): Promise<void> {
  const { name, attributes } = loginChallengeCookie();
  (await cookies()).delete({ name, ...attributes });
}

/**
 * Meldet diesen Browser an, wenn die Anmeldung vollständig ist: Seine
 * bisherige Sitzung endet, die neue beginnt, und das Systemprotokoll hält
 * Anmeldung und Verfahren fest. Der Browser ist danach ein bekanntes Gerät
 * des Kontos, für das die Kontosperre nicht gilt.
 */
export async function signInBrowser(
  user: { id: string; username: string },
  ip: string,
  method: LoginMethod,
): Promise<void> {
  const db = getDb();
  const previous = await currentSessionToken();
  if (previous) await deleteSession(db, previous);
  const { token, expiresAt } = await completeLogin(db, user, ip, method);
  await setSessionCookie(token, expiresAt);
  const device = deviceTokenOrNew(await knownDeviceToken());
  await rememberDevice(db, device, user.id);
  const { name, attributes } = knownDeviceCookie();
  (await cookies()).set(name, device, {
    ...attributes,
    maxAge: KNOWN_DEVICE_TTL_MS / 1000,
  });
}

/**
 * Das Cookie des bekannten Geräts: ein Token je Browser, das für jedes Konto
 * gilt, das sich hier vollständig angemeldet hat (siehe
 * {@link ./known-devices}). Es überdauert das Abmelden.
 */
function knownDeviceCookie() {
  const secure = process.env.NODE_ENV === "production";
  return {
    name: secure ? "__Host-einsatz_geraet" : "einsatz_geraet",
    attributes: {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
    } as const,
  };
}

/** Das Gerätetoken dieses Browsers, falls gesetzt. */
export async function knownDeviceToken(): Promise<string | undefined> {
  return (await cookies()).get(knownDeviceCookie().name)?.value;
}

/** Der Token aus dem Session-Cookie dieses Browsers, falls gesetzt. */
export async function currentSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(sessionCookie().name)?.value;
}

/**
 * `__Host-` verlangt `Secure`, das es nur in Produktion (HTTPS) gibt; Name und
 * Flag hängen deshalb an derselben Entscheidung.
 */
function sessionCookie() {
  const secure = process.env.NODE_ENV === "production";
  return {
    name: secure ? "__Host-einsatz_session" : "einsatz_session",
    attributes: {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
    } as const,
  };
}

/**
 * Der aktuell angemeldete Nutzer anhand des Session-Cookies, oder null. War
 * die Anfrage eine Nutzung, verlängert sie die Sitzung; `recordUse: true` sagt
 * das für Anfragen, denen man es an den Headern nicht ansieht (Uploads per
 * `fetch`).
 */
export async function getCurrentUser(options?: {
  recordUse?: boolean;
}): Promise<AuthenticatedUser | null> {
  const token = await currentSessionToken();
  if (!token) return null;
  const db = getDb();
  const user = await findUserBySessionToken(db, token);
  if (user && (options?.recordUse || isUserActivity(await headers()))) {
    await recordSessionUse(db, token);
  }
  return user;
}

/**
 * Was der Nutzer selbst tut: eine Server Action, oder eine Seite, die der
 * Browser als Dokument lädt (aufgerufen oder neu geladen). Das automatische
 * Neuladen nach Änderungen, Link-Klicks innerhalb der App (beides RSC-Abrufe),
 * die Live-Verbindung und Bilder zählen nicht.
 */
export function isUserActivity(requestHeaders: Headers): boolean {
  return (
    requestHeaders.has("next-action") ||
    requestHeaders.get("sec-fetch-mode") === "navigate"
  );
}

/** Wann die Sitzung dieses Browsers ohne weitere Nutzung endet, oder null. */
export async function currentSessionEnd(): Promise<Date | null> {
  const token = await currentSessionToken();
  return token ? sessionEnd(getDb(), token) : null;
}

/**
 * Wie {@link getCurrentUser}, leitet aber unangemeldete Zugriffe auf /login
 * um. Ein Helfer landet auf „Mein Dienst“ `/h`, außer er ist gerade in die
 * Führung eines Rahmeneinsatzes eingeteilt (Spez. 24); ein Funktionskonto
 * auf seiner Geräteseite `/geraet`.
 */
export async function requireUser(): Promise<AuthenticatedUser> {
  return admitToFullApp(await requireAccountHolder());
}

/** Die Prüfung aus {@link requireUser} für einen schon geprüften Kontoinhaber. */
async function admitToFullApp(
  user: AuthenticatedUser,
): Promise<AuthenticatedUser> {
  if (
    user.role === "helfer" &&
    (await frameOperationIdsLedBy(getDb(), user.id)).length === 0
  ) {
    redirect("/h");
  }
  return user;
}

/**
 * Für die eigene Kontoseite: jeder Angemeldete außer Funktionskonten, auch
 * Helfer (Passwort ändern, Passkey anlegen).
 */
export async function requireAccountHolder(): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return admitAccountHolder(user);
}

function admitAccountHolder(user: AuthenticatedUser): AuthenticatedUser {
  if (user.role === "funktion") redirect("/geraet");
  return user;
}

/**
 * Für die Startseite eines Geräts (`/geraet`): nur Funktionskonten;
 * Unangemeldete gehen zur Anmeldung, alle anderen in ihre Anwendung.
 */
export async function requireFunctionAccount(): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "funktion") redirect("/");
  return user;
}

/**
 * Für Kartenkacheln: jeder, der irgendwo eine Karte sieht, also jeder
 * Angemeldete außer Helfern ohne Einteilung in die Führung und Geräten ohne
 * Zuteilung.
 */
export async function requireMapViewer(): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "funktion") {
    if (!(await allocationOf(getDb(), user.id))) redirect("/geraet");
    return user;
  }
  return requireUser();
}

/**
 * Für „Mein Dienst“ (`/h`): nur Helfer; Unangemeldete gehen zur Anmeldung,
 * alle anderen Rollen in ihre Anwendung.
 */
export async function requireHelfer(): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "funktion") redirect("/geraet");
  if (user.role !== "helfer") redirect("/");
  return user;
}

/**
 * Für „Mein Dienst“ und die Benachrichtigungen (Spezifikation 24): jede
 * Person, die man einteilen kann und die mit eigenem Konto arbeitet, also
 * Helfer, Führung und Admin. Unangemeldete gehen zur Anmeldung,
 * Funktionskonten zu `/geraet`.
 */
export async function requireMyService(): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "funktion") redirect("/geraet");
  return user;
}

/**
 * Für die Seiten der Mobilansicht (`/m`), der Handy-Ansicht der Lage
 * (Spezifikation 05 und 24): jeder, der die Lage eines Rahmeneinsatzes sehen
 * darf. Unangemeldete gehen zur Anmeldung, ein Helfer ohne Einteilung in die
 * Führung zu „Mein Dienst“. Welche Rahmeneinsätze, sagt
 * {@link mayViewMobile}.
 */
export async function requireMobileView(): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "funktion") redirect("/geraet");
  if (
    user.role === "helfer" &&
    (await frameOperationIdsLedBy(getDb(), user.id)).length === 0
  ) {
    redirect("/h");
  }
  return user;
}

/** Erzwingt ein Recht; wem es fehlt, der landet auf der Lageführung (Übersicht). */
export async function requireRight(right: Right): Promise<AuthenticatedUser> {
  const user = await requireUser();
  if (!hasRight(user.role, right)) redirect("/uebersicht");
  return user;
}

/**
 * Der Rahmeneinsatz, um den es geht: seine ID, oder wie sie sich aus dem Objekt
 * ergibt, das eine Action ändert (`null`, wenn es das Objekt nicht gibt).
 */
export type FrameOperationRef =
  | string
  | ((db: Queryable) => Promise<string | null>);

/**
 * Erzwingt ein Recht in einem bestimmten Rahmeneinsatz: Wer in die Führung
 * eingeteilt ist, kommt nur in diesen und mit dem, was seine Funktion gibt
 * ({@link mayInFrameOperation}). Wer alle Rahmeneinsätze sieht, braucht keine
 * Nachschau; für alle anderen gilt ein unbekanntes Objekt als fremd. Mit
 * `lateEntry` reicht für die Mitarbeit auch, bis zum Abschluss in der Führung
 * eingeteilt gewesen zu sein ({@link wasLeadingAtClose}): für den Nachtrag
 * nach Abschluss.
 */
export async function requireFrameOperationRight(
  right: Right,
  frameOperation: FrameOperationRef,
  options: { lateEntry?: boolean } = {},
): Promise<AuthenticatedUser> {
  const signedIn = await getCurrentUser();
  if (!signedIn) redirect("/login");
  // Ein Gerät kommt nur in den Rahmeneinsatz, dem es zugeteilt ist, und nur
  // mit dem, was seine Zuteilung gibt; sonst zurück auf seine Startseite.
  if (signedIn.role === "funktion") {
    const db = getDb();
    const id =
      typeof frameOperation === "function"
        ? await frameOperation(db)
        : frameOperation;
    if (id === null || !(await mayInFrameOperation(db, signedIn, right, id))) {
      redirect("/geraet");
    }
    return signedIn;
  }
  if (
    options.lateEntry === true &&
    right === "einsätze-mitarbeiten" &&
    !seesAllFrameOperations(signedIn.role)
  ) {
    // Die Einteilung ist mit dem Abschluss beendet, der Helfer also nicht
    // mehr in der vollen Anwendung; nachtragen darf er trotzdem.
    const db = getDb();
    const id =
      typeof frameOperation === "function"
        ? await frameOperation(db)
        : frameOperation;
    if (id !== null && (await wasLeadingAtClose(db, signedIn.id, id))) {
      return signedIn;
    }
  }
  const user = await admitToFullApp(admitAccountHolder(signedIn));
  if (seesAllFrameOperations(user.role)) {
    if (!hasRight(user.role, right)) redirect("/uebersicht");
    return user;
  }
  const db = getDb();
  const frameOperationId =
    typeof frameOperation === "function"
      ? await frameOperation(db)
      : frameOperation;
  if (
    frameOperationId === null ||
    !(await mayInFrameOperation(db, user, right, frameOperationId))
  ) {
    redirect("/uebersicht");
  }
  return user;
}

/** Erzwingt Admin-Rechte; Nicht-Admins werden auf die Einsatzübersicht umgeleitet. */
export const requireAdmin = (): Promise<AuthenticatedUser> =>
  requireRight("nutzer-verwalten");
