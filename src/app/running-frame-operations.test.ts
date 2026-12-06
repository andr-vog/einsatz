import { beforeEach, describe, expect, it } from "vitest";
import { assignMember } from "@/server/auth/frame-operation-members";
import { hashPassword } from "@/server/auth/password";
import { insertUser } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import {
  insertFrameOperation,
  setFrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import { freshDb } from "@/test/db";
import { listRunningFrameOperations } from "./running-frame-operations";

let db: Db;

beforeEach(async () => {
  db = await freshDb();
});

const aUser = async (role: "fuehrung" | "mitarbeit") =>
  insertUser(db, {
    username: role,
    passwordHash: await hashPassword("a-good-password"),
    role,
  });

describe("listRunningFrameOperations", () => {
  it("lists the running and prepared Einsätze, not the closed ones", async () => {
    await insertFrameOperation(db, { name: "Marathon", description: null });
    await insertFrameOperation(db, {
      name: "Weihnachtsmarkt",
      description: null,
      status: "planned",
    });
    const closed = await insertFrameOperation(db, {
      name: "Vorbei",
      description: null,
    });
    await setFrameOperationStatus(db, closed.id, "closed");

    const running = await listRunningFrameOperations(
      db,
      await aUser("fuehrung"),
    );

    expect(running.map((o) => [o.name, o.status]).sort()).toEqual([
      ["Marathon", "active"],
      ["Weihnachtsmarkt", "planned"],
    ]);
  });

  it("shows Mitarbeit only the Einsätze it is assigned to", async () => {
    const mine = await insertFrameOperation(db, {
      name: "Brand",
      description: null,
      kind: "single",
    });
    await insertFrameOperation(db, { name: "Marathon", description: null });
    const me = await aUser("mitarbeit");
    await assignMember(db, mine.id, me.id, "chef");

    expect(await listRunningFrameOperations(db, me)).toEqual([
      {
        id: mine.id,
        name: "Brand",
        status: "active",
        kind: "single",
        exercise: false,
        plannedStart: null,
      },
    ]);
  });
});
