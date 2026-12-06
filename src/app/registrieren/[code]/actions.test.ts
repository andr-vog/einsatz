import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookieJar: new Map<string, { value: string }>(),
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.92" }),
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
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { createHelfer } from "@/server/helfer/helfer";
import {
  createRegistrationCode,
  REGISTRATION_CODE_INVALID,
} from "@/server/helfer/registration";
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
  public: ["registerAction"],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    registerAction: [
      rejects("a made-up code", REGISTRATION_CODE_INVALID, () =>
        actions.registerAction("no-such-code", {}),
      ),
      rejects("a code as a number", REGISTRATION_CODE_INVALID, () =>
        actions.registerAction(42 as Bad, {}),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("registerAction", () => {
  async function setup() {
    const unit = await createOrganizationalUnit(
      db,
      { name: "OV Steinheim", kind: "ortsverein", abbreviation: "STM" },
      "chef",
    );
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const { code } = await createRegistrationCode(db, op.id, "chef");
    const input = {
      firstName: "Vico",
      lastName: "Vogelgesang",
      organizationalUnitId: unit.id,
      password: "ein-gutes-langes-passwort",
    };
    return { unit, code, input };
  }

  it("creates the account and signs this device in", async () => {
    const { code, input } = await setup();
    await expect(actions.registerAction(code, input)).rejects.toMatchObject({
      redirectTo: "/h",
    });
    const session = state.cookieJar.get("einsatz_session");
    expect(
      await findUserBySessionToken(db, session?.value ?? ""),
    ).toMatchObject({ username: "STMVicoVogelgesang", role: "helfer" });
  });

  it("lets a pre-created Helfer wait for the Führung, signed out", async () => {
    const { unit, code, input } = await setup();
    await createHelfer(
      db,
      {
        firstName: "Vico",
        lastName: "Vogelgesang",
        organizationalUnitId: unit.id,
        email: null,
      },
      "chef",
    );
    expect(await actions.registerAction(code, input)).toEqual({
      waiting: "STMVicoVogelgesang",
    });
    expect(state.cookieJar.has("einsatz_session")).toBe(false);
  });
});
