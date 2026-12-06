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
vi.mock("./actions", () => ({ registerAction: async () => ({}) }));
vi.mock("../../h/actions", () => ({ markPresentAction: async () => ({}) }));

import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { createRegistrationCode } from "@/server/helfer/registration";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPublicPage } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import RegistrationPage from "./page";
import type { RegistrationFormProps } from "./RegistrationForm";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

const open = async (code: string) =>
  (
    (await RegistrationPage({
      params: Promise.resolve({ code }),
    })) as ReactElement<{ children: ReactElement<RegistrationFormProps> }>
  ).props.children.props;

expectPublicPage(RegistrationPage, {
  actAs,
  props: () => ({ params: Promise.resolve({ code: "egal" }) }),
});

describe("registration page", () => {
  async function code() {
    await createOrganizationalUnit(
      db,
      { name: "OV Steinheim", kind: "ortsverein", abbreviation: "STM" },
      "chef",
    );
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    return (await createRegistrationCode(db, op.id, "chef")).code;
  }

  it("offers registration to someone signed out", async () => {
    const props = await open(await code());
    expect(props).toMatchObject({
      mode: "register",
      frameOperation: "Stadtlauf",
      units: [{ abbreviation: "STM" }],
    });
  });

  it("lets a signed-in Helfer report present", async () => {
    const valid = await code();
    await actAs("helfer");
    expect(await open(valid)).toMatchObject({
      mode: "present",
      frameOperation: "Stadtlauf",
      displayName: "Hanna Helfer",
    });
  });

  it("registers no one else who is signed in", async () => {
    const valid = await code();
    await actAs("fuehrung");
    expect((await open(valid)).mode).toBe("not-helfer");
  });

  it("says when the code is not valid", async () => {
    await actAs("helfer");
    expect(await open("no-such-code")).toEqual({ mode: "invalid" });
  });
});
