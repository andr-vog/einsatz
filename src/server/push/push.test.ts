import { afterEach, describe, expect, it, vi } from "vitest";
import { insertUser } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { freshDb } from "@/test/db";
import { aSubscription, queuedPushes, subscribe } from "@/test/push";
import { ValidationError } from "../validation";
import {
  deviceLabel,
  forgetVapidKeys,
  PUSH_INVALID,
  PUSH_SERVICE_UNKNOWN,
  queuePush,
  removeSubscription,
  requireSubscription,
  saveSubscription,
  subscriptionCount,
  vapidKeys,
  vapidSubject,
} from "./push";

afterEach(() => {
  forgetVapidKeys();
  vi.unstubAllEnvs();
});

const aUser = async (db: Db, username = "hanna") =>
  (await insertUser(db, { username, passwordHash: "x", role: "mitarbeit" })).id;

const withEndpoint = (endpoint: string) => ({
  ...aSubscription(),
  endpoint,
});

const message = {
  title: "Neue Einteilung",
  body: "RK 83/1, Helfer (E)",
  url: "/h",
  tag: "einteilung-1",
};

describe("requireSubscription", () => {
  it("takes what a browser delivers from the known push services", () => {
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/QGuQyavXutnMp",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) {
      expect(requireSubscription(withEndpoint(endpoint)).endpoint).toBe(
        endpoint,
      );
    }
  });

  it("refuses any other address, so the server never posts into its own network", () => {
    for (const endpoint of [
      "https://intranet.example.org/push",
      "https://fcm.googleapis.com.evil.example/x",
      "https://localhost/fcm.googleapis.com",
    ]) {
      expect(() => requireSubscription(withEndpoint(endpoint))).toThrow(
        PUSH_SERVICE_UNKNOWN,
      );
    }
    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com:8443/fcm/send/abc",
      "https://user@fcm.googleapis.com/fcm/send/abc",
      "kein Link",
      42,
    ]) {
      expect(() =>
        requireSubscription({ ...aSubscription(), endpoint }),
      ).toThrow(PUSH_INVALID);
    }
  });

  it("refuses missing or odd keys", () => {
    for (const keys of [
      undefined,
      {},
      { p256dh: "abc", auth: 1 },
      { p256dh: "a b", auth: "abc" },
      { p256dh: "a".repeat(201), auth: "abc" },
    ]) {
      expect(() => requireSubscription({ ...aSubscription(), keys })).toThrow(
        ValidationError,
      );
    }
    expect(() => requireSubscription(null)).toThrow(PUSH_INVALID);
  });
});

describe("deviceLabel", () => {
  it("names the kind of device, nothing more", () => {
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1)")).toBe(
      "iPhone",
    );
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 15; Pixel 9)")).toBe(
      "Android",
    );
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe(
      "Windows",
    );
    expect(deviceLabel(null)).toBe("Gerät");
  });
});

describe("subscriptions", () => {
  it("switch on per device, again without a second row, and off again", async () => {
    const db = await freshDb();
    const hanna = await aUser(db);
    await subscribe(db, hanna, 1);
    await subscribe(db, hanna, 1);
    await subscribe(db, hanna, 2);
    expect(await subscriptionCount(db, hanna)).toBe(2);

    await removeSubscription(db, hanna, aSubscription(1).endpoint);

    expect(await subscriptionCount(db, hanna)).toBe(1);
  });

  it("belong to whoever switched on last on a shared device", async () => {
    const db = await freshDb();
    const hanna = await aUser(db, "hanna");
    const paul = await aUser(db, "paul");
    await subscribe(db, hanna, 1);
    await saveSubscription(db, paul, aSubscription(1), null);

    expect(await subscriptionCount(db, hanna)).toBe(0);
    expect(await subscriptionCount(db, paul)).toBe(1);
  });

  it("cannot be switched off by someone else", async () => {
    const db = await freshDb();
    const hanna = await aUser(db, "hanna");
    const paul = await aUser(db, "paul");
    const endpoint = await subscribe(db, hanna, 1);

    await removeSubscription(db, paul, endpoint);
    await removeSubscription(db, paul, 42);

    expect(await subscriptionCount(db, hanna)).toBe(1);
  });
});

describe("queuePush", () => {
  it("queues for every device of the people, once each", async () => {
    const db = await freshDb();
    const hanna = await aUser(db, "hanna");
    await subscribe(db, hanna, 1);
    await subscribe(db, hanna, 2);

    await queuePush(db, [hanna, hanna], message);

    expect(await queuedPushes(db)).toEqual([
      expect.objectContaining({ ...message, urgent: false }),
      expect.objectContaining({ ...message, urgent: false }),
    ]);
  });

  it("queues nothing for people without Benachrichtigungen or deactivated", async () => {
    const db = await freshDb();
    const hanna = await aUser(db, "hanna");
    const paul = await aUser(db, "paul");
    await subscribe(db, paul, 1);
    await db.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [
      paul,
    ]);

    await queuePush(db, [hanna, paul], message);
    await queuePush(db, [], message);

    expect(await queuedPushes(db)).toEqual([]);
  });
});

describe("vapidKeys", () => {
  it("creates one key pair on first need and keeps it, the private key sealed", async () => {
    const db = await freshDb();
    const first = await vapidKeys(db);
    forgetVapidKeys();
    const again = await vapidKeys(db);

    expect(again).toEqual(first);
    expect(first.publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/);
    const { rows } = await db.query<{ private_key: string }>(
      "SELECT private_key FROM push_keys",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].private_key).not.toContain(first.privateKey);
  });
});

describe("vapidSubject", () => {
  it("names the https address of the application, else a placeholder", () => {
    vi.stubEnv("WEBAUTHN_RP_ID", "einsatz.example.org");
    expect(vapidSubject()).toBe("https://einsatz.example.org");
    vi.stubEnv("WEBAUTHN_RP_ID", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(vapidSubject()).toBe("mailto:einsatz@example.org");
  });
});
