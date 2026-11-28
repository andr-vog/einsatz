import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/operationlog/operation-log";
import { insertOperation } from "@/server/operations/operations";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  assignMember,
  isMember,
  listAssignableUsers,
  listMembers,
  listOperationIdsOfMember,
  unassignMember,
} from "./operation-members";
import { insertUser, type Role } from "./users";

async function setup() {
  const db = await freshDb();
  const op = await insertOperation(db, { name: "Lage", description: null });
  return { db, op };
}

const aUser = (db: Db, username: string, role: Role = "mitarbeit") =>
  insertUser(db, { username, passwordHash: "x", role });

describe("assignMember", () => {
  it("assigns a Mitarbeit to the Einsatz and records it", async () => {
    const { db, op } = await setup();
    const carla = await aUser(db, "carla");

    await assignMember(db, op.id, carla.id, "anna");

    expect(await isMember(db, op.id, carla.id)).toBe(true);
    expect(await listMembers(db, op.id)).toEqual([
      { id: carla.id, username: "carla" },
    ]);
    expect(await listLogEntries(db, op.id)).toEqual([
      expect.objectContaining({
        kind: "mitarbeit-zugewiesen",
        actor: "anna",
        text: "Nutzer „carla“ als Mitarbeit zugewiesen",
      }),
    ]);
  });

  it("changes nothing when the Nutzer is already assigned", async () => {
    const { db, op } = await setup();
    const carla = await aUser(db, "carla");
    await assignMember(db, op.id, carla.id, "anna");
    await assignMember(db, op.id, carla.id, "anna");
    expect(await listLogEntries(db, op.id)).toHaveLength(1);
  });

  it.each([
    ["Führung", "fuehrung"],
    ["Admin", "admin"],
    ["Einsatzleiter mobil", "einsatzleiter_mobil"],
  ] as const)("refuses a Nutzer with the role %s", async (_label, role) => {
    const { db, op } = await setup();
    const user = await aUser(db, "dora", role);
    await expect(assignMember(db, op.id, user.id, "anna")).rejects.toThrow(
      new ValidationError(
        "Nur Nutzer mit der Rolle Mitarbeit lassen sich zuweisen.",
      ),
    );
  });

  it("refuses a deactivated Nutzer, an unknown one and an unknown Einsatz", async () => {
    const { db, op } = await setup();
    const carla = await aUser(db, "carla");
    await db.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [
      carla.id,
    ]);
    await expect(assignMember(db, op.id, carla.id, "anna")).rejects.toThrow(
      "Nur Nutzer mit der Rolle Mitarbeit lassen sich zuweisen.",
    );
    await expect(
      assignMember(db, op.id, "00000000-0000-0000-0000-000000000099", "anna"),
    ).rejects.toThrow("Nutzer nicht gefunden.");
    const ernst = await aUser(db, "ernst");
    await expect(
      assignMember(db, "00000000-0000-0000-0000-000000000099", ernst.id, "a"),
    ).rejects.toThrow("Einsatz nicht gefunden.");
  });

  it("refuses a closed Einsatz", async () => {
    const { db, op } = await setup();
    await db.query("UPDATE operations SET status = 'closed' WHERE id = $1", [
      op.id,
    ]);
    const carla = await aUser(db, "carla");
    await expect(assignMember(db, op.id, carla.id, "anna")).rejects.toThrow(
      "Der Einsatz ist abgeschlossen.",
    );
  });
});

describe("unassignMember", () => {
  it("takes the Zuweisung back and records it", async () => {
    const { db, op } = await setup();
    const carla = await aUser(db, "carla");
    await assignMember(db, op.id, carla.id, "anna");

    await unassignMember(db, op.id, carla.id, "anna");
    await unassignMember(db, op.id, carla.id, "anna");

    expect(await isMember(db, op.id, carla.id)).toBe(false);
    expect((await listLogEntries(db, op.id)).map((e) => e.text)).toEqual([
      "Nutzer „carla“ als Mitarbeit zugewiesen",
      "Zuweisung von Nutzer „carla“ entzogen",
    ]);
  });
});

describe("listAssignableUsers", () => {
  it("lists the active Mitarbeit by name", async () => {
    const { db } = await setup();
    const zora = await aUser(db, "zora");
    const carla = await aUser(db, "carla");
    await aUser(db, "anna", "fuehrung");
    const gone = await aUser(db, "gone");
    await db.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [
      gone.id,
    ]);
    expect(await listAssignableUsers(db)).toEqual([
      { id: carla.id, username: "carla" },
      { id: zora.id, username: "zora" },
    ]);
  });
});

describe("listOperationIdsOfMember", () => {
  it("names the Einsätze a Nutzer is assigned to", async () => {
    const { db, op } = await setup();
    await insertOperation(db, { name: "B", description: null });
    const carla = await aUser(db, "carla");
    await assignMember(db, op.id, carla.id, "anna");
    expect(await listOperationIdsOfMember(db, carla.id)).toEqual([op.id]);
  });
});
