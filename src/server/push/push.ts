import { randomUUID } from "node:crypto";
import { generateVAPIDKeys } from "web-push";
import { openSecret, sealSecret } from "@/server/auth/secret-box";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import type { Queryable } from "@/server/db/db";
import { assertObject, ValidationError } from "@/server/validation";

/*
 * Benachrichtigungen per Web Push (Spezifikation 24, Etappe 4): freiwillig,
 * je Gerät eingeschaltet, eine Ergänzung und kein Ersatz für die
 * Alarmierung. Der Inhalt ist knapp (kein Stichwort, keine Adresse, keine
 * Patientendaten), die Zustellung nicht garantiert, es gibt keine Quittung.
 */

/** Was ein Gerät anzeigt; `url` öffnet ein Tipp darauf. */
export interface PushMessage {
  title: string;
  body: string;
  url: string;
  /** Gleicher `tag` ersetzt eine ältere Benachrichtigung auf dem Gerät. */
  tag: string;
  /** Alarmierung und Ankündigung: sofort zustellen, auch im Energiesparen. */
  urgent?: boolean;
}

export const PUSH_INVALID = "Dieses Gerät meldet keine gültige Push-Adresse.";
export const PUSH_SERVICE_UNKNOWN =
  "Der Push-Dienst dieses Browsers ist unbekannt. Benachrichtigungen gehen mit Chrome, Firefox, Edge, Samsung Internet und Safari.";

/**
 * Die Push-Dienste der Betriebssysteme und Browser. Nur an sie schickt der
 * Server etwas: Die Adresse kommt vom Gerät, und eine beliebige Adresse
 * wäre ein Weg, den Server Anfragen ins eigene Netz stellen zu lassen.
 */
const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];

const knownHost = (host: string) =>
  PUSH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Prüft, was der Browser als Abo liefert (`PushSubscription.toJSON()`). */
export function requireSubscription(raw: unknown): PushSubscriptionInput {
  assertObject(raw, PUSH_INVALID);
  const { endpoint, keys } = raw;
  if (typeof endpoint !== "string" || endpoint.length > 2000) {
    throw new ValidationError(PUSH_INVALID);
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new ValidationError(PUSH_INVALID);
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username) {
    throw new ValidationError(PUSH_INVALID);
  }
  if (!knownHost(url.hostname.toLowerCase())) {
    throw new ValidationError(PUSH_SERVICE_UNKNOWN);
  }
  assertObject(keys, PUSH_INVALID);
  const { p256dh, auth } = keys;
  if (
    typeof p256dh !== "string" ||
    typeof auth !== "string" ||
    p256dh.length > 200 ||
    auth.length > 100 ||
    !BASE64URL.test(p256dh) ||
    !BASE64URL.test(auth)
  ) {
    throw new ValidationError(PUSH_INVALID);
  }
  return { endpoint: url.href, p256dh, auth };
}

/** Ein Name fürs Gerät, nur zum Wiedererkennen: aus dem User-Agent. */
export function deviceLabel(userAgent: string | null): string {
  const ua = userAgent ?? "";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  if (/Linux/.test(ua)) return "Linux";
  return "Gerät";
}

/**
 * Schaltet Benachrichtigungen für ein Gerät ein. Meldet sich dasselbe Gerät
 * (dieselbe Adresse) erneut, gehört es danach dieser Person: Auf einem
 * geteilten Handy bekommt nur, wer zuletzt eingeschaltet hat.
 */
export async function saveSubscription(
  db: Queryable,
  userId: string,
  raw: unknown,
  userAgent: string | null,
): Promise<void> {
  const s = requireSubscription(raw);
  await db.query(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, device_label)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (endpoint) DO UPDATE
       SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh,
           auth = EXCLUDED.auth, device_label = EXCLUDED.device_label`,
    [
      randomUUID(),
      userId,
      s.endpoint,
      s.p256dh,
      s.auth,
      deviceLabel(userAgent),
    ],
  );
}

/** Schaltet Benachrichtigungen für ein Gerät der Person aus. */
export async function removeSubscription(
  db: Queryable,
  userId: string,
  endpoint: unknown,
): Promise<void> {
  if (typeof endpoint !== "string") return;
  await db.query(
    "DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2",
    [userId, endpoint],
  );
}

/** Auf wie vielen Geräten die Person Benachrichtigungen eingeschaltet hat. */
export async function subscriptionCount(
  db: Queryable,
  userId: string,
): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM push_subscriptions WHERE user_id = $1",
    [userId],
  );
  return rows[0].n;
}

/**
 * Legt eine Benachrichtigung für alle Geräte der Personen ab, in derselben
 * Transaktion wie ihr Anlass; der Zusteller holt sie ab. Wer keine
 * Benachrichtigungen eingeschaltet hat oder deaktiviert ist, bekommt nichts.
 */
export async function queuePush(
  tx: Queryable,
  userIds: readonly string[],
  message: PushMessage,
): Promise<void> {
  if (userIds.length === 0) return;
  await tx.query(
    `INSERT INTO push_outbox (id, subscription_id, title, body, url, tag, urgent)
     SELECT gen_random_uuid(), s.id, $2, $3, $4, $5, $6
       FROM push_subscriptions s JOIN users u ON u.id = s.user_id
      WHERE s.user_id = ANY($1::uuid[]) AND u.deactivated_at IS NULL`,
    [
      [...new Set(userIds)],
      message.title,
      message.body,
      message.url,
      message.tag,
      message.urgent === true,
    ],
  );
}

/** Wer gerade auf diesem Fahrzeug oder Trupp eingeteilt ist. */
export async function crewOf(
  tx: Queryable,
  frameOperationVehicleId: string,
): Promise<string[]> {
  const { rows } = await tx.query<{ user_id: string }>(
    `SELECT user_id FROM assignments
      WHERE frame_operation_vehicle_id = $1 AND ended_at IS NULL`,
    [frameOperationVehicleId],
  );
  return rows.map((r) => r.user_id);
}

/** Wer gerade in dieser Stelle (UHS, Bereitstellungsraum) eingeteilt ist. */
export async function staffOf(
  tx: Queryable,
  stationId: string,
): Promise<string[]> {
  const { rows } = await tx.query<{ user_id: string }>(
    `SELECT user_id FROM assignments
      WHERE station_id = $1 AND ended_at IS NULL`,
    [stationId],
  );
  return rows.map((r) => r.user_id);
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

const PRIVATE_CONTEXT = "push_keys.private_key";

const cache = globalThis as unknown as { __einsatzVapidKeys?: VapidKeys };

/**
 * Das VAPID-Schlüsselpaar des Servers; beim ersten Bedarf erzeugt und
 * abgelegt, danach prozessweit gemerkt. Ein neues Paar machte alle
 * eingeschalteten Geräte ungültig, deshalb gibt es genau eines.
 */
export async function vapidKeys(db: Queryable): Promise<VapidKeys> {
  if (cache.__einsatzVapidKeys) return cache.__einsatzVapidKeys;
  const fresh = generateVAPIDKeys();
  await db.query(
    `INSERT INTO push_keys (public_key, private_key) VALUES ($1, $2)
     ON CONFLICT (id) DO NOTHING`,
    [fresh.publicKey, sealSecret(fresh.privateKey, PRIVATE_CONTEXT)],
  );
  const { rows } = await db.query<{ public_key: string; private_key: string }>(
    "SELECT public_key, private_key FROM push_keys",
  );
  const keys = {
    publicKey: rows[0].public_key,
    privateKey: openSecret(rows[0].private_key, PRIVATE_CONTEXT),
  };
  cache.__einsatzVapidKeys = keys;
  return keys;
}

/** Vergisst das gemerkte Schlüsselpaar; für Tests. */
export function forgetVapidKeys(): void {
  cache.__einsatzVapidKeys = undefined;
}

/**
 * Womit sich der Server bei den Push-Diensten als Absender nennt: die
 * https-Adresse der Anwendung (wie für Passkeys). Apple lehnt localhost ab;
 * in der Entwicklung reicht eine Platzhalter-Adresse.
 */
export function vapidSubject(): string {
  const origin = webauthnConfig()?.origins.find(
    (o) => o.startsWith("https://") && !o.includes("localhost"),
  );
  return origin ?? "mailto:einsatz@example.org";
}
