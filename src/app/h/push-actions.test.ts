import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1)" }),
  cookies: async () => ({
    get: (name: string) =>
      name.includes("session") && state.token
        ? { value: state.token }
        : undefined,
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));
// Kein Push-Dienst im Test: Was „Test senden“ verschickt, sieht der Test.
const webPush = vi.hoisted(() => ({
  sendNotification: vi.fn(async () => ({ statusCode: 201 })),
  generateVAPIDKeys: () => ({
    publicKey:
      "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
    privateKey: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  }),
}));
vi.mock("web-push", () => webPush);

import { PUSH_SERVICE_UNKNOWN, subscriptionCount } from "@/server/push/push";
import { TEST_GONE, TEST_SENT } from "@/server/push/push-delivery";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresMyService,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { aSubscription } from "@/test/push";
import { signIn } from "@/test/sign-in";
import * as actions from "./push-actions";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectEveryActionRequiresMyService(actions, { actAs });

expectBadCallsRejected(
  actions,
  {
    enablePushAction: [
      rejects("an address of no known push service", PUSH_SERVICE_UNKNOWN, () =>
        actions.enablePushAction({
          ...aSubscription(),
          endpoint: "https://intranet.example.org/push",
        }),
      ),
    ],
    disablePushAction: [
      {
        what: "an address as a number, which switches nothing off",
        answer: {},
        call: () => actions.disablePushAction(42 as Bad),
      },
    ],
    testPushAction: [
      rejects("an address as a number", TEST_GONE, () =>
        actions.testPushAction(42 as Bad),
      ),
    ],
  },
  { db: () => db, actAs: () => actAs("helfer") },
);

describe("Benachrichtigungen", () => {
  const userId = async () =>
    (
      await db.query<{ id: string }>(
        "SELECT u.id FROM users u JOIN sessions s ON s.user_id = u.id ORDER BY s.last_seen_at DESC LIMIT 1",
      )
    ).rows[0].id;

  it.each(["helfer", "fuehrung", "admin"] as const)(
    "%s switches on for this device, sends a test and switches off again",
    async (role) => {
      await actAs(role);
      const subscription = aSubscription();

      expect(await actions.enablePushAction(subscription)).toEqual({});
      const id = await userId();
      expect(await subscriptionCount(db, id)).toBe(1);

      expect(await actions.testPushAction(subscription.endpoint)).toEqual({
        message: TEST_SENT,
      });
      expect(webPush.sendNotification).toHaveBeenCalledWith(
        expect.objectContaining({ endpoint: subscription.endpoint }),
        expect.stringContaining("Test"),
        expect.objectContaining({ urgency: "high" }),
      );

      expect(await actions.disablePushAction(subscription.endpoint)).toEqual(
        {},
      );
      expect(await subscriptionCount(db, id)).toBe(0);
      expect(await actions.testPushAction(subscription.endpoint)).toEqual({
        error: TEST_GONE,
      });
    },
  );
});
