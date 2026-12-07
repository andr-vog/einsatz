import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookies: new Map<string, string>(),
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => {
      const value = state.cookies.get(name);
      return value === undefined ? undefined : { value };
    },
  }),
}));

import type { ReactElement } from "react";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { createIncident } from "@/server/incidents/incidents";
import { createRoomCode, redeemRoomCode } from "@/server/staging/room-devices";
import { createStation } from "@/server/strength/stations";
import type { StagingRoomViewProps } from "@/staging/StagingRoomView";
import { freshDb } from "@/test/db";
import { expectPageRequiresRoomDevice } from "@/test/page-checks";
import { aRoomTablet } from "@/test/patient-device";
import { signIn } from "@/test/sign-in";
import Page from "./page";

const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.cookies.clear();
});

expectPageRequiresRoomDevice(Page, {
  signOut: async () => {
    state.cookies.clear();
    state.cookies.set("einsatz_session", await signIn(db(), "admin"));
  },
});

describe("RaumPage", () => {
  it("shows only its room, Einsätze with number and Stichwort", async () => {
    const op = await createFrameOperation(db(), { name: "Hochwasser" });
    const nord = await createStation(db(), {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    await createStation(db(), {
      frameOperationId: op.id,
      name: "BR Süd",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    await createIncident(db(), {
      frameOperationId: op.id,
      title: "Keller unter Wasser, Familie Maier",
      keyword: "Wasser 1",
      actor: "anna",
    });
    const { code } = await createRoomCode(db(), {
      stationId: nord.id,
      actor: "chef",
    });
    state.cookies.set(
      "einsatz_raum",
      (await redeemRoomCode(db(), { code })).token,
    );

    const { props } = (await Page()) as ReactElement<StagingRoomViewProps>;

    expect(props.room).toEqual({ id: nord.id, name: "BR Nord" });
    expect(props.device).toEqual({ label: "Raumgerät 1" });
    expect(props.otherRooms.map((r) => r.name)).toEqual(["BR Süd"]);
    expect(props.incidents).toEqual([
      expect.objectContaining({ number: 1, title: "Wasser 1" }),
    ]);
  });

  it("shows a BR-Tablet the room of its allocation under its own name", async () => {
    const op = await createFrameOperation(db(), { name: "Hochwasser" });
    const nord = await createStation(db(), {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    state.cookies.set(
      "einsatz_session",
      (await aRoomTablet(db(), op.id, nord.id, "BR-Tablet-1")).token,
    );

    const { props } = (await Page()) as ReactElement<StagingRoomViewProps>;

    expect(props.room).toEqual({ id: nord.id, name: "BR Nord" });
    expect(props.device).toEqual({ label: "BR-Tablet-1" });
  });

  it("sends a Funktionskonto without a room to its device page", async () => {
    const op = await createFrameOperation(db(), { name: "Hochwasser" });
    state.cookies.set(
      "einsatz_session",
      (await aRoomTablet(db(), op.id, null)).token,
    );
    await expect(Page()).rejects.toMatchObject({ redirectTo: "/geraet" });
  });
});
