import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import {
  findHelfer,
  HELFER_NOT_FOUND,
  listHelfer,
} from "@/server/helfer/helfer";
import {
  findInvitation,
  INVITATION_TTL_MS,
  NO_MAIL_ADDRESS,
} from "@/server/helfer/invitations";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import { INVALID_ID, NOT_A_UUID, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

const {
  createHelferAction,
  createInvitationAction,
  importHelferAction,
  mailInvitationAction,
  setHelferActiveAction,
  updateHelferAction,
} = actions;

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectEveryActionRequiresLogin(actions, {
  leadOnly: [
    "createHelferAction",
    "createInvitationAction",
    "importHelferAction",
    "mailInvitationAction",
    "setHelferActiveAction",
    "updateHelferAction",
  ],
  actAs,
});

const VICO = { firstName: "Vico", lastName: "Vogelgesang" };

expectBadCallsRejected(
  actions,
  {
    createHelferAction: [
      rejects("no names", "Vorname und Nachname sind Pflicht.", () =>
        createHelferAction({ firstName: "", lastName: "" }),
      ),
      rejects("an unknown unit", "Gliederung nicht gefunden.", () =>
        createHelferAction({
          ...VICO,
          organizationalUnitId: "00000000-0000-0000-0000-000000000000",
        }),
      ),
    ],
    importHelferAction: [
      rejects("no list", "Ungültige Liste.", () => importHelferAction({})),
    ],
    updateHelferAction: [
      rejects("an ID that is no UUID", INVALID_ID, () =>
        updateHelferAction(NOT_A_UUID, VICO),
      ),
    ],
    setHelferActiveAction: [
      rejects("an ID that is no UUID", INVALID_ID, () =>
        setHelferActiveAction(NOT_A_UUID, false),
      ),
      rejects("an account that is no Helfer", HELFER_NOT_FOUND, (f) =>
        setHelferActiveAction(f.userId, false),
      ),
    ],
    createInvitationAction: [
      rejects("an ID that is no UUID", INVALID_ID, () =>
        createInvitationAction(NOT_A_UUID),
      ),
      rejects("an account that is no Helfer", HELFER_NOT_FOUND, (f) =>
        createInvitationAction(f.userId),
      ),
    ],
    mailInvitationAction: [
      rejects("an ID that is no UUID", INVALID_ID, () =>
        mailInvitationAction(NOT_A_UUID),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("Helfer page actions", () => {
  async function steinheim() {
    return createOrganizationalUnit(
      db,
      { name: "OV Steinheim", kind: "ortsverein", abbreviation: "STM" },
      "admin",
    );
  }

  it("lets the Führung create, rename, invite and deactivate a Helfer", async () => {
    await actAs("fuehrung");
    const unit = await steinheim();

    expect(
      await createHelferAction({ ...VICO, organizationalUnitId: unit.id }),
    ).toEqual({ username: "STMVicoVogelgesang" });
    const [vico] = await listHelfer(db);

    expect(
      await updateHelferAction(vico.id, {
        ...VICO,
        organizationalUnitId: unit.id,
        email: "vico@example.org",
      }),
    ).toEqual({});
    expect((await findHelfer(db, vico.id))?.email).toBe("vico@example.org");

    const before = Date.now();
    const link = await createInvitationAction(vico.id);
    expect(await findInvitation(db, link.token)).toMatchObject({
      userId: vico.id,
    });
    expect(Date.parse(link.expiresAt ?? "") - before).toBeGreaterThanOrEqual(
      INVITATION_TTL_MS - 1000,
    );

    expect(await setHelferActiveAction(vico.id, false)).toEqual({});
    expect((await findHelfer(db, vico.id))?.active).toBe(false);
  });

  it("imports a list of names", async () => {
    await actAs("admin");
    const unit = await steinheim();
    expect(
      await importHelferAction({
        organizationalUnitId: unit.id,
        text: "Koch, Stefan\nVico Vogelgesang\n",
      }),
    ).toMatchObject({
      created: ["STMStefanKoch", "STMVicoVogelgesang"],
      skipped: [],
    });
  });

  it("says when there is no address to mail the invitation to", async () => {
    await actAs("fuehrung");
    const unit = await steinheim();
    await createHelferAction({ ...VICO, organizationalUnitId: unit.id });
    const [vico] = await listHelfer(db);
    expect(await mailInvitationAction(vico.id)).toEqual({
      error: NO_MAIL_ADDRESS,
    });
  });
});
