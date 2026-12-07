import { beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@/server/auth/password";
import { insertUser } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import {
  insertFrameOperation,
  setFrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import { freshDb } from "@/test/db";
import { assignAsAssistant, insertHelferUser } from "@/test/sign-in";
import { listRunningFrameOperations } from "./running-frame-operations";

let db: Db;

beforeEach(async () => {
  db = await freshDb();
});

const aUser = async (role: "fuehrung" | "helfer") => {
  const passwordHash = await hashPassword("a-good-password");
  const { id } =
    role === "helfer"
      ? await insertHelferUser(db, role, passwordHash)
      : await insertUser(db, { username: role, passwordHash, role });
  return { id, role };
};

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

  it("shows a Helfer only the Einsätze they lead or assist", async () => {
    const mine = await insertFrameOperation(db, {
      name: "Brand",
      description: null,
      kind: "single",
    });
    await insertFrameOperation(db, { name: "Marathon", description: null });
    const me = await aUser("helfer");
    await assignAsAssistant(db, mine.id, me.id);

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
