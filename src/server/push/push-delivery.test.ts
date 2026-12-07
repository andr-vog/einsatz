import { describe, expect, it, vi } from "vitest";
import { insertUser } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { freshDb } from "@/test/db";
import { queuedPushes, subscribe } from "@/test/push";
import { queuePush, subscriptionCount } from "./push";
import {
  deliverDue,
  outcomeOf,
  type PushTransport,
  sendTestPush,
  TEST_FAILED,
  TEST_GONE,
  TEST_SENT,
} from "./push-delivery";

const message = {
  title: "Neuer Einsatz für RK 83/1",
  body: "E 3 · mehr unter „Mein Dienst“",
  url: "/h",
  tag: "einsatz-1",
  urgent: true,
};

async function setup() {
  const db = await freshDb();
  const { id } = await insertUser(db, {
    username: "hanna",
    passwordHash: "x",
    role: "mitarbeit",
  });
  const endpoint = await subscribe(db, id);
  return { db, userId: id, endpoint };
}

const answering = (status: number) =>
  vi.fn<PushTransport>().mockResolvedValue(status);

const lastSuccess = async (db: Db) =>
  (
    await db.query<{ last_success_at: Date | null }>(
      "SELECT last_success_at FROM push_subscriptions",
    )
  ).rows[0]?.last_success_at;

describe("outcomeOf", () => {
  it("reads the answer of the push service", () => {
    expect(outcomeOf(201)).toBe("zugestellt");
    expect(outcomeOf(404)).toBe("abgemeldet");
    expect(outcomeOf(410)).toBe("abgemeldet");
    expect(outcomeOf(429)).toBe("später");
    expect(outcomeOf(503)).toBe("später");
    expect(outcomeOf(400)).toBe("abgelehnt");
    expect(outcomeOf(413)).toBe("abgelehnt");
  });
});

describe("deliverDue", () => {
  it("hands what is due to the push service and forgets it", async () => {
    const { db, userId, endpoint } = await setup();
    await queuePush(db, [userId], message);
    const transport = answering(201);

    expect(await deliverDue(db, transport)).toBe(1);

    expect(transport).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint }),
      expect.objectContaining(message),
    );
    expect(await queuedPushes(db)).toEqual([]);
    expect(await lastSuccess(db)).toBeInstanceOf(Date);
    expect(await deliverDue(db, transport)).toBe(0);
  });

  it("drops the device when the push service says it is gone", async () => {
    const { db, userId } = await setup();
    await queuePush(db, [userId], message);

    await deliverDue(db, answering(410));

    expect(await subscriptionCount(db, userId)).toBe(0);
    expect(await queuedPushes(db)).toEqual([]);
  });

  it("drops a refused Benachrichtigung but keeps the device", async () => {
    const { db, userId } = await setup();
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    await queuePush(db, [userId], message);

    await deliverDue(db, answering(400));

    expect(await queuedPushes(db)).toEqual([]);
    expect(await subscriptionCount(db, userId)).toBe(1);
    expect(warned).toHaveBeenCalledWith(
      expect.stringContaining("fcm.googleapis.com"),
    );
  });

  it("tries again later after a failure, then gives up", async () => {
    const { db, userId } = await setup();
    await queuePush(db, [userId], message);
    const failing = vi
      .fn<PushTransport>()
      .mockRejectedValue(new Error("ECONNRESET"));

    await deliverDue(db, failing);
    expect(await queuedPushes(db)).toHaveLength(1);
    expect(await deliverDue(db, failing)).toBe(0);

    await db.query(
      "UPDATE push_outbox SET attempts = 5, next_attempt_at = now()",
    );
    expect(await deliverDue(db, failing)).toBe(0);
    expect(await queuedPushes(db)).toEqual([]);
  });

  it("lets a Benachrichtigung lapse that the push service would no longer keep", async () => {
    const { db, userId } = await setup();
    await queuePush(db, [userId], message);
    await db.query(
      "UPDATE push_outbox SET created_at = now() - interval '31 minutes'",
    );
    const transport = answering(201);

    expect(await deliverDue(db, transport)).toBe(0);
    expect(transport).not.toHaveBeenCalled();
  });
});

describe("sendTestPush", () => {
  it("sends at once to this one device of the person", async () => {
    const { db, userId, endpoint } = await setup();
    const transport = answering(201);

    expect(await sendTestPush(db, transport, userId, endpoint)).toEqual({
      ok: true,
      message: TEST_SENT,
    });
    expect(transport).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint }),
      expect.objectContaining({ title: "Test", url: "/h" }),
    );
    expect(await lastSuccess(db)).toBeInstanceOf(Date);
  });

  it("says when the device is gone or the push service refuses", async () => {
    const { db, userId, endpoint } = await setup();

    expect(await sendTestPush(db, answering(503), userId, endpoint)).toEqual({
      ok: false,
      message: TEST_FAILED,
    });
    expect(await sendTestPush(db, answering(410), userId, endpoint)).toEqual({
      ok: false,
      message: TEST_GONE,
    });
    expect(await subscriptionCount(db, userId)).toBe(0);
  });

  it("sends nothing to a device of someone else", async () => {
    const { db, endpoint } = await setup();
    const { id: paul } = await insertUser(db, {
      username: "paul",
      passwordHash: "x",
      role: "mitarbeit",
    });
    const transport = answering(201);

    expect(await sendTestPush(db, transport, paul, endpoint)).toEqual({
      ok: false,
      message: TEST_GONE,
    });
    expect(await sendTestPush(db, transport, paul, 42)).toMatchObject({
      ok: false,
    });
    expect(transport).not.toHaveBeenCalled();
  });
});
