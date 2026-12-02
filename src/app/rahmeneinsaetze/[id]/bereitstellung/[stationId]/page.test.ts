import { randomUUID } from "node:crypto";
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
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));

import { assignMember } from "@/server/auth/frame-operation-members";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { acceptVehicle } from "@/server/staging/staging-stays";
import { createStation } from "@/server/strength/stations";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import BereitstellungsraumPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresLogin(BereitstellungsraumPage, {
  actAs,
  props: () => ({
    params: Promise.resolve({ id: randomUUID(), stationId: randomUUID() }),
  }),
  refuses: ["mitarbeit"],
});

const visit = async (id: string, stationId: string) =>
  (await BereitstellungsraumPage({
    params: Promise.resolve({ id, stationId }),
  })) as { props: Record<string, unknown> };

async function aRoom(
  kind: "bereitstellungsraum" | "uhs" = "bereitstellungsraum",
) {
  const op = await createFrameOperation(db, { name: "Stadtlauf" });
  const room = await createStation(db, {
    frameOperationId: op.id,
    name: "BR Nord",
    kind,
    author: "anna",
  });
  return { op, room };
}

describe("Bereitstellungsraum page", () => {
  it("shows the room with the vehicles in it", async () => {
    await actAs("fuehrung");
    const { op, room } = await aRoom();
    await acceptVehicle(db, {
      frameOperationId: op.id,
      stationId: room.id,
      arrival: {
        callSign: "Florian 1/44",
        vehicleType: "LF 20",
        organizationalUnitName: null,
        crew: { leaders: 1, subLeaders: 1, crew: 7 },
        arrivedAt: null,
        contactName: null,
        contactPhone: "0170 1",
        note: null,
      },
      actor: "anna",
    });

    const { props } = await visit(op.id, room.id);

    expect(props).toMatchObject({
      frameOperationId: op.id,
      frameOperationName: "Stadtlauf",
      room: { id: room.id, name: "BR Nord" },
      readOnly: false,
      stays: [{ callSign: "Florian 1/44", contactPhone: "0170 1" }],
    });
  });

  it("is open to a Mitarbeit assigned to the Rahmeneinsatz", async () => {
    await actAs("mitarbeit");
    const { op, room } = await aRoom();
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, op.id, me?.id as string, "chef");

    expect((await visit(op.id, room.id)).props.room).toMatchObject({
      name: "BR Nord",
    });
  });

  it("is not found for a Stelle that is no Bereitstellungsraum", async () => {
    await actAs("fuehrung");
    const { op, room } = await aRoom("uhs");

    await expect(visit(op.id, room.id)).rejects.toMatchObject({
      notFound: true,
    });
  });

  it("is not found for a room of another Rahmeneinsatz or a malformed id", async () => {
    await actAs("fuehrung");
    const { room } = await aRoom();
    const other = await createFrameOperation(db, { name: "Andere" });

    await expect(visit(other.id, room.id)).rejects.toMatchObject({
      notFound: true,
    });
    await expect(visit(other.id, "raum")).rejects.toMatchObject({
      notFound: true,
    });
  });
});
