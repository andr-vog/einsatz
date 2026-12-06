import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookieJar: new Map<string, { value: string }>(),
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.91" }),
  cookies: async () => ({
    get: (name: string) => state.cookieJar.get(name),
    set: (name: string, value: string) => {
      state.cookieJar.set(name, { value });
    },
    delete: (name: string | { name: string }) => {
      state.cookieJar.delete(typeof name === "string" ? name : name.name);
    },
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { findUserBySessionToken } from "@/server/auth/sessions";
import { createHelfer } from "@/server/helfer/helfer";
import {
  createInvitation,
  findInvitation,
  INVITATION_INVALID,
} from "@/server/helfer/invitations";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.cookieJar.clear();
  if (caller === "anonymous") return;
  state.cookieJar.set("einsatz_session", { value: await signIn(db, caller) });
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  state.cookieJar.clear();
});

expectEveryActionRequiresLogin(actions, {
  public: ["redeemInvitationAction"],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    redeemInvitationAction: [
      rejects("a made-up token", INVITATION_INVALID, () =>
        actions.redeemInvitationAction("no-such-link", "ein-langes-passwort"),
      ),
      rejects("a token as a number", INVITATION_INVALID, () =>
        actions.redeemInvitationAction(42 as Bad, "ein-langes-passwort"),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("redeeming an invitation", () => {
  it("sets the password, spends the invitation and signs this device in", async () => {
    const unit = await createOrganizationalUnit(
      db,
      { name: "OV Steinheim", kind: "ortsverein", abbreviation: "STM" },
      "chef",
    );
    const vico = await createHelfer(
      db,
      {
        firstName: "Vico",
        lastName: "Vogelgesang",
        organizationalUnitId: unit.id,
        email: null,
      },
      "chef",
    );
    const { token } = await createInvitation(db, vico.id, "chef");

    await expect(
      actions.redeemInvitationAction(token, "ein-gutes-langes-passwort"),
    ).rejects.toMatchObject({ redirectTo: "/h" });

    expect(await findInvitation(db, token)).toBeNull();
    const session = state.cookieJar.get("einsatz_session");
    expect(
      await findUserBySessionToken(db, session?.value ?? ""),
    ).toMatchObject({ id: vico.id, role: "helfer" });
  });
});
