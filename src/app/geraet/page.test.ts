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
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { DeviceWaiting } from "@/devices/DeviceWaiting";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { createStation } from "@/server/strength/stations";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageForFunctionAccount } from "@/test/page-checks";
import {
  aDisplayDevice,
  aRoomTablet,
  aUhs,
  aUhsTablet,
} from "@/test/patient-device";
import { signIn } from "@/test/sign-in";
import { logoutAction } from "../account/actions";
import GeraetPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageForFunctionAccount(GeraetPage, { actAs });

const visit = async () =>
  (await GeraetPage()) as { type: unknown; props: Record<string, unknown> };

describe("device start page", () => {
  it("waits, named, while the display is not allocated", async () => {
    state.token = (await aDisplayDevice(db, null, "ELW-Anzeige")).token;

    const page = await visit();

    expect(page.type).toBe(DeviceWaiting);
    expect(page.props).toMatchObject({
      name: "ELW-Anzeige",
      kind: "anzeige",
      logout: logoutAction,
    });
  });

  it("sends an allocated display to the dashboard of its Rahmeneinsatz", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    state.token = (await aDisplayDevice(db, op.id)).token;

    await expect(visit()).rejects.toMatchObject({
      redirectTo: `/rahmeneinsaetze/${op.id}/dashboard`,
    });
  });

  it("sends an allocated UHS-Tablet to the board of its UHS", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const uhs = await aUhs(db, op.id);
    state.token = (await aUhsTablet(db, op.id, uhs)).token;

    await expect(visit()).rejects.toMatchObject({ redirectTo: "/patienten" });
  });

  it("sends an allocated BR-Tablet to the view of its room", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const room = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    state.token = (await aRoomTablet(db, op.id, room.id)).token;

    await expect(visit()).rejects.toMatchObject({ redirectTo: "/raum" });
  });

  it("waits again once its Rahmeneinsatz is closed", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    state.token = (await aDisplayDevice(db, op.id)).token;
    await closeFrameOperation(db, op.id);

    expect((await visit()).type).toBe(DeviceWaiting);
  });
});
