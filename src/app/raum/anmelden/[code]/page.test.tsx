import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));

import type { ReactElement } from "react";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { createRoomCode } from "@/server/staging/room-devices";
import { createStation } from "@/server/strength/stations";
import { RoomSignIn } from "@/staging/RoomDevicePages";
import { freshDb } from "@/test/db";
import { expectPageRequiresRoomCode } from "@/test/page-checks";
import Page from "./page";

beforeEach(async () => {
  state.db = await freshDb();
});

expectPageRequiresRoomCode(Page);

describe("RaumAnmeldenPage", () => {
  it("names the room of a valid code and signs in only on request", async () => {
    const db = state.db as Db;
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    const room = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    const { code } = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
    });

    const shown = (await Page({
      params: Promise.resolve({ code }),
    })) as ReactElement<{ roomName: string }>;

    expect(shown.type).toBe(RoomSignIn);
    expect(shown.props.roomName).toBe("BR Nord");
    const { rows } = await db.query("SELECT session_hash FROM room_devices");
    expect(rows[0].session_hash).toBeNull();
  });
});
