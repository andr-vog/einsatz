import { describe, expect, it } from "vitest";
import {
  closeFrameOperation,
  reopenFrameOperation,
} from "@/server/frame-operations/frame-operation-lifecycle";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  createViewLink,
  deleteAllViewLinks,
  deleteViewLink,
  listViewLinks,
  resolveViewAccess,
} from "./view-links";

async function aFrameOperation(db: Awaited<ReturnType<typeof freshDb>>) {
  return insertFrameOperation(db, { name: "Hochwasser", description: null });
}

describe("view links repository", () => {
  it("creates a named view link and lists it", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const created = await createViewLink(db, {
      frameOperationId: op.id,
      label: "Leitstelle",
    });
    expect(created.id).toBeTruthy();
    expect(created.token).toBeTruthy();

    const [loaded] = await listViewLinks(db, op.id);
    expect(loaded).toMatchObject({
      id: created.id,
      frameOperationId: op.id,
      label: "Leitstelle",
      token: created.token,
    });
  });

  it("lists links oldest first", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await createViewLink(db, { frameOperationId: op.id, label: "erster" });
    await createViewLink(db, { frameOperationId: op.id, label: "zweiter" });
    const labels = (await listViewLinks(db, op.id)).map((l) => l.label);
    expect(labels).toEqual(["erster", "zweiter"]);
  });

  it("gives each link a distinct token", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const a = await createViewLink(db, { frameOperationId: op.id, label: "a" });
    const b = await createViewLink(db, { frameOperationId: op.id, label: "b" });
    expect(a.token).not.toBe(b.token);
  });

  it("deletes only the chosen link, leaving the others valid", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const a = await createViewLink(db, { frameOperationId: op.id, label: "a" });
    const b = await createViewLink(db, { frameOperationId: op.id, label: "b" });

    await deleteViewLink(db, op.id, a.id);

    const remaining = await listViewLinks(db, op.id);
    expect(remaining.map((l) => l.id)).toEqual([b.id]);
    expect(await resolveViewAccess(db, a.token)).toBeNull();
    expect(await resolveViewAccess(db, b.token)).toEqual({
      frameOperationId: op.id,
    });
  });

  it("refuses to delete an Ansichtslink of another Rahmeneinsatz and keeps it", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const other = await aFrameOperation(db);
    const link = await createViewLink(db, {
      frameOperationId: op.id,
      label: "a",
    });

    await expect(deleteViewLink(db, other.id, link.id)).rejects.toThrow(
      new ValidationError("Ansichtslink nicht gefunden."),
    );
    expect(await listViewLinks(db, op.id)).toEqual([link]);
  });

  it("reports an Ansichtslink that no longer exists", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const link = await createViewLink(db, {
      frameOperationId: op.id,
      label: "a",
    });
    await deleteViewLink(db, op.id, link.id);

    await expect(deleteViewLink(db, op.id, link.id)).rejects.toThrow(
      new ValidationError("Ansichtslink nicht gefunden."),
    );
  });

  it("resolves access only while the frame operation is active", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    expect(await resolveViewAccess(db, "nope")).toBeNull();

    await closeFrameOperation(db, op.id);
    const link = await createViewLink(db, {
      frameOperationId: op.id,
      label: "Leitstelle",
    });
    expect(await resolveViewAccess(db, link.token)).toBeNull();

    await reopenFrameOperation(db, op.id);
    expect(await resolveViewAccess(db, link.token)).toEqual({
      frameOperationId: op.id,
    });
  });

  it("allows a blank label and lists it", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const created = await createViewLink(db, {
      frameOperationId: op.id,
      label: "",
    });
    const [loaded] = await listViewLinks(db, op.id);
    expect(loaded).toMatchObject({ id: created.id, label: "" });
  });

  it("scopes links to their frame operation", async () => {
    const db = await freshDb();
    const a = await aFrameOperation(db);
    const b = await aFrameOperation(db);
    await createViewLink(db, { frameOperationId: a.id, label: "a" });
    expect(await listViewLinks(db, b.id)).toHaveLength(0);
  });
});

describe("deleteAllViewLinks", () => {
  it("leaves another Rahmeneinsatz's Ansichtslinks alone", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const other = await aFrameOperation(db);
    await createViewLink(db, { frameOperationId: op.id, label: "Leitstelle" });
    const otherLink = await createViewLink(db, {
      frameOperationId: other.id,
      label: "Stab",
    });

    await deleteAllViewLinks(db, op.id);

    expect(await listViewLinks(db, op.id)).toEqual([]);
    expect(await listViewLinks(db, other.id)).toEqual([otherLink]);
  });
});

describe("Ansichtslinks of a Rahmeneinsatz in Vorbereitung", () => {
  it("resolve, so the Lagekarte can be shared before the Dienst begins", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Weihnachtsmarkt",
      description: null,
      status: "planned",
    });
    const link = await createViewLink(db, {
      frameOperationId: op.id,
      label: "Stab",
    });
    expect(await resolveViewAccess(db, link.token)).toEqual({
      frameOperationId: op.id,
    });
  });
});
