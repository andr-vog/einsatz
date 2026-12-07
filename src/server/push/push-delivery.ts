import { sendNotification } from "web-push";
import type { Queryable } from "@/server/db/db";
import { getDb } from "@/server/db/pg";
import { type PushMessage, vapidKeys, vapidSubject } from "./push";

/** Wie oft der Zusteller nachsieht, ob etwas ansteht. */
export const DELIVERY_INTERVAL_MS = 2000;
/** Nach so vielen Fehlversuchen wird eine Benachrichtigung verworfen. */
export const MAX_ATTEMPTS = 5;
/** So lange hält der Push-Dienst eine Alarmierung für ein Gerät ohne Netz. */
export const URGENT_TTL_S = 30 * 60;
/** So lange hält er alles andere. */
export const NORMAL_TTL_S = 6 * 60 * 60;

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * Schickt eine verschlüsselte Benachrichtigung an den Push-Dienst eines
 * Geräts; der HTTP-Status der Antwort, ein Netzwerkfehler wirft.
 */
export type PushTransport = (
  target: PushTarget,
  message: PushMessage,
) => Promise<number>;

/** Der echte Versand über `web-push`. */
export function webPushTransport(db: Queryable): PushTransport {
  return async (target, message) => {
    const keys = await vapidKeys(db);
    try {
      const result = await sendNotification(
        {
          endpoint: target.endpoint,
          keys: { p256dh: target.p256dh, auth: target.auth },
        },
        JSON.stringify({
          title: message.title,
          body: message.body,
          url: message.url,
          tag: message.tag,
        }),
        {
          vapidDetails: { subject: vapidSubject(), ...keys },
          TTL: message.urgent ? URGENT_TTL_S : NORMAL_TTL_S,
          urgency: message.urgent ? "high" : "normal",
          timeout: 10_000,
        },
      );
      return result.statusCode;
    } catch (error) {
      const status = (error as { statusCode?: unknown }).statusCode;
      if (typeof status === "number") return status;
      throw error;
    }
  };
}

/** Wie ein Versuch ausging. */
export type DeliveryOutcome =
  | "zugestellt"
  | "abgemeldet"
  | "abgelehnt"
  | "später";

/**
 * Was eine Antwort des Push-Dienstes bedeutet: 2xx angenommen; 404/410 das
 * Gerät hat Benachrichtigungen beendet (deinstalliert, abgemeldet); 429 und
 * 5xx später erneut; alles andere lehnt diese Benachrichtigung ab.
 */
export function outcomeOf(status: number): DeliveryOutcome {
  if (status >= 200 && status < 300) return "zugestellt";
  if (status === 404 || status === 410) return "abgemeldet";
  if (status === 429 || status >= 500) return "später";
  return "abgelehnt";
}

interface DueRow {
  id: string;
  subscription_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  title: string;
  body: string;
  url: string;
  tag: string;
  urgent: boolean;
  attempts: number;
}

/**
 * Stellt zu, was ansteht. Jede Zeile wird zuerst für eine Minute in
 * Anspruch genommen (ein zweiter Lauf nimmt sie nicht), dann versucht:
 * zugestellt oder abgelehnt wird sie gelöscht, ein abgemeldetes Gerät
 * verliert sein Abo, sonst geht es später mit wachsendem Abstand weiter.
 * Was länger liegt, als der Push-Dienst es halten würde, verfällt.
 */
export async function deliverDue(
  db: Queryable,
  transport: PushTransport,
): Promise<number> {
  await db.query(
    `DELETE FROM push_outbox
      WHERE created_at < now() - make_interval(secs =>
              CASE WHEN urgent THEN $1::int ELSE $2::int END)
         OR attempts >= $3`,
    [URGENT_TTL_S, NORMAL_TTL_S, MAX_ATTEMPTS],
  );
  const { rows } = await db.query<DueRow>(
    `UPDATE push_outbox o
        SET attempts = o.attempts + 1,
            next_attempt_at = now() + interval '1 minute'
       FROM push_subscriptions s
      WHERE s.id = o.subscription_id
        AND o.id IN (SELECT id FROM push_outbox
                      WHERE next_attempt_at <= now()
                      ORDER BY created_at
                      LIMIT 20
                      FOR UPDATE SKIP LOCKED)
      RETURNING o.id, o.subscription_id, s.endpoint, s.p256dh, s.auth,
                o.title, o.body, o.url, o.tag, o.urgent, o.attempts`,
  );
  await Promise.all(rows.map((row) => deliverOne(db, transport, row)));
  return rows.length;
}

async function deliverOne(
  db: Queryable,
  transport: PushTransport,
  row: DueRow,
): Promise<void> {
  let outcome: DeliveryOutcome;
  try {
    outcome = outcomeOf(await transport(row, row));
  } catch {
    outcome = "später";
  }
  if (outcome === "abgemeldet") {
    await db.query("DELETE FROM push_subscriptions WHERE id = $1", [
      row.subscription_id,
    ]);
    return;
  }
  if (outcome === "später") {
    await db.query(
      `UPDATE push_outbox
          SET next_attempt_at = now() + make_interval(secs => $2::int)
        WHERE id = $1`,
      [row.id, 10 * 2 ** (row.attempts - 1)],
    );
    return;
  }
  await db.query("DELETE FROM push_outbox WHERE id = $1", [row.id]);
  if (outcome === "zugestellt") {
    await db.query(
      "UPDATE push_subscriptions SET last_success_at = now() WHERE id = $1",
      [row.subscription_id],
    );
  } else {
    console.warn(
      `Benachrichtigung vom Push-Dienst abgelehnt (${new URL(row.endpoint).hostname}).`,
    );
  }
}

/** Was „Test senden“ dem Helfer sagt. */
export const TEST_SENT =
  "Gesendet. Die Benachrichtigung sollte gleich auf diesem Gerät erscheinen.";
export const TEST_GONE =
  "Dieses Gerät ist beim Push-Dienst nicht mehr angemeldet. Bitte Benachrichtigungen aus- und wieder einschalten.";
export const TEST_FAILED =
  "Der Push-Dienst hat die Benachrichtigung nicht angenommen. Bitte später noch einmal versuchen.";

/**
 * „Test senden“: sofort und nur an dieses eine Gerät der Person, ohne
 * Umweg über die Warteschlange, damit der Helfer gleich sieht, ob es geht.
 */
export async function sendTestPush(
  db: Queryable,
  transport: PushTransport,
  userId: string,
  endpoint: unknown,
): Promise<{ ok: boolean; message: string }> {
  if (typeof endpoint !== "string") return { ok: false, message: TEST_GONE };
  const { rows } = await db.query<PushTargetRow>(
    `SELECT id, endpoint, p256dh, auth FROM push_subscriptions
      WHERE user_id = $1 AND endpoint = $2`,
    [userId, endpoint],
  );
  const target = rows[0];
  if (!target) return { ok: false, message: TEST_GONE };
  let outcome: DeliveryOutcome;
  try {
    outcome = outcomeOf(
      await transport(target, {
        title: "Test",
        body: "Benachrichtigungen kommen auf diesem Gerät an.",
        url: "/h",
        tag: "test",
        urgent: true,
      }),
    );
  } catch {
    outcome = "später";
  }
  if (outcome === "zugestellt") {
    await db.query(
      "UPDATE push_subscriptions SET last_success_at = now() WHERE id = $1",
      [target.id],
    );
    return { ok: true, message: TEST_SENT };
  }
  if (outcome === "abgemeldet") {
    await db.query("DELETE FROM push_subscriptions WHERE id = $1", [target.id]);
    return { ok: false, message: TEST_GONE };
  }
  return { ok: false, message: TEST_FAILED };
}

interface PushTargetRow extends PushTarget {
  id: string;
}

/** An globalThis gepinnt wie Traccar: Im Dev-Modus soll nur ein Zusteller laufen. */
const globalForDelivery = globalThis as unknown as {
  __einsatzPushDelivery?: ReturnType<typeof setInterval>;
};

/**
 * Startet den Zusteller: alle zwei Sekunden, ein Lauf nach dem anderen. Ein
 * Fehler hält den Server nicht an; der nächste Lauf versucht es erneut.
 */
export function startPushDelivery(): void {
  if (globalForDelivery.__einsatzPushDelivery) return;
  let running = false;
  globalForDelivery.__einsatzPushDelivery = setInterval(() => {
    if (running) return;
    running = true;
    const db = getDb();
    deliverDue(db, webPushTransport(db))
      .catch((error) =>
        console.error("Benachrichtigungen nicht zugestellt:", error),
      )
      .finally(() => {
        running = false;
      });
  }, DELIVERY_INTERVAL_MS);
}

export function stopPushDelivery(): void {
  clearInterval(globalForDelivery.__einsatzPushDelivery);
  globalForDelivery.__einsatzPushDelivery = undefined;
}
