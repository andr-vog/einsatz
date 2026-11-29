import { describe, expect, it } from "vitest";
import { NO_ROUTE } from "@/journal/entry-route";
import type { Db } from "@/server/db/db";
import { appendEntry, listEntries } from "@/server/journal/journal";
import { ValidationError } from "@/server/validation";
import {
  createViewLink,
  listViewLinks,
  resolveViewAccess,
} from "@/server/viewlinks/view-links";
import { freshDb, raceBehindLock } from "@/test/db";
import {
  createOperation,
  OPERATION_OPENED_ENTRY_TEXT,
} from "./create-operation";
import {
  closeOperation,
  OPERATION_CLOSED_ENTRY_TEXT,
  reopenOperation,
} from "./operation-lifecycle";
import { getOperation } from "./operations";

describe("closeOperation / reopenOperation", () => {
  it('closes an active operation and appends an automatic "Einsatz geschlossen" entry', async () => {
    const db = await freshDb();
    const op = await createOperation(db, { name: "Hochwasser" });
    await closeOperation(db, op.id);

    expect((await getOperation(db, op.id))?.status).toBe("closed");
    const entries = await listEntries(db, op.id);
    expect(entries).toHaveLength(2);
    expect(entries[1]).toMatchObject({
      number: 2,
      type: "einsatz-geschlossen",
      text: OPERATION_CLOSED_ENTRY_TEXT,
      author: null,
    });
  });

  it('reopens a closed operation and appends an automatic "Einsatz eröffnet" entry', async () => {
    const db = await freshDb();
    const op = await createOperation(db, { name: "Hochwasser" });
    await closeOperation(db, op.id);
    await reopenOperation(db, op.id);

    expect((await getOperation(db, op.id))?.status).toBe("active");
    const entries = await listEntries(db, op.id);
    expect(entries.map((e) => e.type)).toEqual([
      "einsatz-eröffnet",
      "einsatz-geschlossen",
      "einsatz-eröffnet",
    ]);
    expect(entries.map((e) => e.number)).toEqual([1, 2, 3]);
    expect(entries[2].text).toBe(OPERATION_OPENED_ENTRY_TEXT);
  });

  it("does nothing when closing an already-closed operation (no duplicate milestone)", async () => {
    const db = await freshDb();
    const op = await createOperation(db, { name: "Hochwasser" });
    await closeOperation(db, op.id);
    await closeOperation(db, op.id);

    expect(
      (await listEntries(db, op.id)).filter(
        (e) => e.type === "einsatz-geschlossen",
      ),
    ).toHaveLength(1);
  });

  it("writes one milestone when the operation is closed twice at once", async () => {
    const db = await freshDb();
    const op = await createOperation(db, { name: "Hochwasser" });

    await raceBehindLock(db, "SELECT id FROM frame_operations FOR UPDATE", [
      () => closeOperation(db, op.id),
      () => closeOperation(db, op.id),
    ]);

    expect(
      (await listEntries(db, op.id)).filter(
        (e) => e.type === "einsatz-geschlossen",
      ),
    ).toHaveLength(1);
  });

  it("does nothing when reopening an already-active operation", async () => {
    const db = await freshDb();
    const op = await createOperation(db, { name: "Hochwasser" });
    await reopenOperation(db, op.id);
    expect(await listEntries(db, op.id)).toHaveLength(1); // only the initial opening entry
  });

  it("leaves a closed operation fully editable (no write-lock)", async () => {
    const db = await freshDb();
    const op = await createOperation(db, { name: "Hochwasser" });
    await closeOperation(db, op.id);
    await appendEntry(db, {
      operationId: op.id,
      text: "nachträglich",
      type: "manuell",
      author: "anna",
      route: NO_ROUTE,
    });
    expect(
      (await listEntries(db, op.id)).some((e) => e.text === "nachträglich"),
    ).toBe(true);
  });
});

describe("closing an operation deletes its Ansichtslinks", () => {
  async function operationWithLinks(db: Db) {
    const op = await createOperation(db, { name: "Hochwasser" });
    for (const label of ["Leitstelle", "Stab"]) {
      await createViewLink(db, { operationId: op.id, label });
    }
    return op;
  }

  it("removes every Ansichtslink of the closed operation", async () => {
    const db = await freshDb();
    const op = await operationWithLinks(db);

    await closeOperation(db, op.id);

    expect(await listViewLinks(db, op.id)).toEqual([]);
  });

  it("changes nothing when the operation is already closed", async () => {
    const db = await freshDb();
    const op = await createOperation(db, { name: "Hochwasser" });
    await closeOperation(db, op.id);
    const link = await createViewLink(db, {
      operationId: op.id,
      label: "Leitstelle",
    });

    await closeOperation(db, op.id);

    expect(await listViewLinks(db, op.id)).toEqual([link]);
  });

  it("keeps old links dead after reopening, while new ones work", async () => {
    const db = await freshDb();
    const op = await createOperation(db, { name: "Hochwasser" });
    const oldViewLink = await createViewLink(db, {
      operationId: op.id,
      label: "Leitstelle",
    });

    await closeOperation(db, op.id);
    await reopenOperation(db, op.id);

    expect(await resolveViewAccess(db, oldViewLink.token)).toBeNull();
    const newViewLink = await createViewLink(db, {
      operationId: op.id,
      label: "Leitstelle",
    });
    expect(await resolveViewAccess(db, newViewLink.token)).toEqual({
      operationId: op.id,
    });
  });

  it.each([
    ["closing", closeOperation],
    ["reopening", reopenOperation],
  ])("rejects %s with an Einsatz-ID that is not a UUID", async (_, change) => {
    const db = await freshDb();
    await expect(change(db, "op-1")).rejects.toThrow(
      new ValidationError("Ungültige ID."),
    );
  });
});
