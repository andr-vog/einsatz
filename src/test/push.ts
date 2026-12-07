import type { Queryable } from "@/server/db/db";
import { saveSubscription } from "@/server/push/push";

/** Ein Abo, wie es ein Browser liefert; `n` macht die Adresse eindeutig. */
export const aSubscription = (n = 1) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/geraet-${n}`,
  expirationTime: null,
  keys: {
    p256dh:
      "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
    auth: "tBHItJI5svbpez7KI4CCXg",
  },
});

/** Schaltet für die Person Benachrichtigungen auf einem Gerät ein. */
export async function subscribe(
  db: Queryable,
  userId: string,
  n = 1,
): Promise<string> {
  const subscription = aSubscription(n);
  await saveSubscription(
    db,
    userId,
    subscription,
    "Mozilla/5.0 (Linux; Android 15)",
  );
  return subscription.endpoint;
}

/** Was auf Zustellung wartet: an welches Gerät, mit welchem Inhalt. */
export async function queuedPushes(db: Queryable) {
  const { rows } = await db.query<{
    endpoint: string;
    title: string;
    body: string;
    url: string;
    tag: string;
    urgent: boolean;
  }>(
    `SELECT s.endpoint, o.title, o.body, o.url, o.tag, o.urgent
       FROM push_outbox o JOIN push_subscriptions s ON s.id = o.subscription_id
      ORDER BY o.created_at, o.title`,
  );
  return rows;
}
