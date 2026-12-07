import { randomUUID } from "node:crypto";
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
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));

import {
  createDashboardAction,
  deleteDashboardAction,
  saveDashboardAction,
  saveNoteAction,
} from "@/app/dashboard/actions";
import { DashboardView } from "@/dashboard/DashboardView";
import { STANDARD_LAYOUT } from "@/dashboard/layout";
import { LOOK_AGAIN_MS } from "@/devices/DeviceWaiting";
import { assignMember } from "@/server/auth/frame-operation-members";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { endDeviceAllocation } from "@/server/devices/device-allocations";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { aDisplayDevice } from "@/test/patient-device";
import { signIn } from "@/test/sign-in";
import DashboardFensterPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresLogin(DashboardFensterPage, {
  actAs,
  props: () => ({ params: Promise.resolve({ id: randomUUID() }) }),
  refuses: ["mitarbeit"],
});

const visit = async (id: string) =>
  (await DashboardFensterPage({ params: Promise.resolve({ id }) })) as {
    type: unknown;
    props: Record<string, unknown>;
  };

describe("Dashboard-Fenster page", () => {
  it("shows the data of the Rahmeneinsatz and the dashboards, editable for Führung", async () => {
    await actAs("fuehrung");
    const op = await createFrameOperation(db, { name: "Stadtlauf" });

    const page = await visit(op.id);

    expect(page.type).toBe(DashboardView);
    expect(page.props).toMatchObject({
      data: { frameOperation: { id: op.id, name: "Stadtlauf" } },
      dashboards: [
        { name: "Standard", standard: true, layout: STANDARD_LAYOUT },
      ],
      canEdit: true,
      onCreate: createDashboardAction,
      onSave: saveDashboardAction,
      onDelete: deleteDashboardAction,
      onSaveNote: saveNoteAction,
    });
  });

  it("is open, read only, to a Mitarbeit assigned to the Rahmeneinsatz", async () => {
    await actAs("mitarbeit");
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, op.id, me?.id as string, "chef");

    expect((await visit(op.id)).props.canEdit).toBe(false);
  });

  it("shows a display the dashboard of the Rahmeneinsatz it is allocated to, read only, looking again", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const other = await createFrameOperation(db, { name: "Markt" });
    state.token = (await aDisplayDevice(db, op.id)).token;

    expect((await visit(op.id)).props).toMatchObject({
      canEdit: false,
      lookAgainMs: LOOK_AGAIN_MS,
    });
    await expect(visit(other.id)).rejects.toMatchObject({
      redirectTo: "/geraet",
    });
  });

  it("sends a display back to its start page once its allocation ended", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const display = await aDisplayDevice(db, op.id);
    state.token = display.token;
    await endDeviceAllocation(db, op.id, display.userId, "chef");

    await expect(visit(op.id)).rejects.toMatchObject({
      redirectTo: "/geraet",
    });
  });

  it("is not found for an id that is not a UUID", async () => {
    await actAs("fuehrung");
    await expect(visit("dashboard.png")).rejects.toMatchObject({
      notFound: true,
    });
  });
});
