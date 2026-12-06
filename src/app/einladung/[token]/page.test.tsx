import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
}));
vi.mock("./actions", () => ({
  redeemInvitationAction: async () => ({}),
}));

import { createHelfer } from "@/server/helfer/helfer";
import { createInvitation } from "@/server/helfer/invitations";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPublicPage } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import type { InvitationForm } from "./InvitationForm";
import InvitationPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

const open = async (token: string) =>
  (await InvitationPage({
    params: Promise.resolve({ token }),
  })) as ReactElement<{
    children: ReactElement<Parameters<typeof InvitationForm>[0]>;
  }>;

expectPublicPage(InvitationPage, {
  actAs,
  props: () => ({ params: Promise.resolve({ token: "egal" }) }),
});

describe("invitation page", () => {
  it("greets the Helfer a valid invitation belongs to", async () => {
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
    expect((await open(token)).props.children.props.owner).toEqual({
      firstName: "Vico",
      username: "STMVicoVogelgesang",
    });
  });

  it("names no one for an invitation that is not valid", async () => {
    expect((await open("no-such-link")).props.children.props.owner).toBeNull();
  });
});
