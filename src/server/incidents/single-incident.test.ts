import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  closeFrameOperation,
  reopenFrameOperation,
} from "@/server/frame-operations/frame-operation-lifecycle";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { listEntries, listIncidentEntries } from "@/server/journal/journal";
import { listMapSymbols } from "@/server/mapsymbols/map-symbols";
import { createSection } from "@/server/sections/sections";
import { setOrganizationDefaultView } from "@/server/settings/app-settings";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  createIncident,
  listIncidents,
  listSymbolIncidents,
} from "./incidents";
import {
  createSingleIncident,
  EXPANDED_ENTRY_TEXT,
  expandToFrameOperation,
} from "./single-incident";

const create = (
  db: Db,
  over: Partial<Parameters<typeof createSingleIncident>[1]> = {},
) =>
  createSingleIncident(db, {
    title: "Brand Gartenhaus",
    actor: "chef",
    ...over,
  });

describe("createSingleIncident", () => {
  it("creates an active Einzeleinsatz named after the Einsatz, with E 1 in it", async () => {
    const db = await freshDb();
    const { frameOperationId, incidentId } = await create(db, {
      keyword: "B 1",
      reporter: "Leitstelle",
      freeText: "Rauch sichtbar",
    });

    expect(await getFrameOperation(db, frameOperationId)).toMatchObject({
      name: "Brand Gartenhaus",
      kind: "single",
      status: "active",
    });
    expect(await listIncidents(db, frameOperationId)).toMatchObject([
      { id: incidentId, number: 1, title: "Brand Gartenhaus", keyword: "B 1" },
    ]);
  });

  it("writes only „Einsatz eröffnet“ into the Rahmen-ETB, without a number, and the Freitext into the ETB of E 1", async () => {
    const db = await freshDb();
    const { frameOperationId, incidentId } = await create(db, {
      keyword: "B 1",
      freeText: "Rauch sichtbar",
    });

    expect(
      (await listEntries(db, frameOperationId)).map((e) => e.text),
    ).toEqual(["Einsatz eröffnet: Brand Gartenhaus – Stichwort B 1"]);
    expect(
      (await listIncidentEntries(db, incidentId)).map((e) => [
        e.text,
        e.author,
      ]),
    ).toEqual([["Rauch sichtbar", "chef"]]);
  });

  it("centres the Standardausschnitt on a new Einsatzstelle", async () => {
    const db = await freshDb();
    const { frameOperationId } = await create(db, {
      site: { lat: 49.1, lng: 9.2 },
    });

    expect(
      (await getFrameOperation(db, frameOperationId))?.defaultView,
    ).toEqual({ lat: 49.1, lng: 9.2, zoom: 16 });
    expect(await listMapSymbols(db, frameOperationId)).toMatchObject([
      { lat: 49.1, lng: 9.2 },
    ]);
  });

  it("takes the organisation's Standardausschnitt without an Einsatzstelle", async () => {
    const db = await freshDb();
    await setOrganizationDefaultView(
      db,
      { lat: 49, lng: 9.3, zoom: 13 },
      "chef",
    );
    const { frameOperationId } = await create(db);

    expect(
      (await getFrameOperation(db, frameOperationId))?.defaultView,
    ).toEqual({ lat: 49, lng: 9.3, zoom: 13 });
  });

  it("rejects an empty Bezeichnung and persists nothing", async () => {
    const db = await freshDb();
    await expect(create(db, { title: " " })).rejects.toThrow(
      new ValidationError("Die Bezeichnung darf nicht leer sein."),
    );
    expect(
      (await db.query("SELECT 1 FROM frame_operations")).rows,
    ).toHaveLength(0);
  });

  it("takes no existing Kartenzeichen as its Einsatzstelle", async () => {
    const db = await freshDb();
    await expect(
      create(db, {
        site: { mapSymbolId: "00000000-0000-4000-8000-000000000000" } as never,
      }),
    ).rejects.toThrow(new ValidationError("Ungültige Einsatzstelle."));
  });
});

describe("the Einsatzstelle of an Einzeleinsatz", () => {
  it("is marked as the one of an Einzeleinsatz, until it is expanded", async () => {
    const db = await freshDb();
    const { frameOperationId } = await create(db, {
      site: { lat: 49, lng: 9 },
    });
    const [symbol] = await listMapSymbols(db, frameOperationId);

    expect(
      (await listSymbolIncidents(db, frameOperationId)).get(symbol.id),
    ).toMatchObject({ number: 1, title: "Brand Gartenhaus", single: true });

    await expandToFrameOperation(db, frameOperationId, "anna");
    expect(
      (await listSymbolIncidents(db, frameOperationId)).get(symbol.id),
    ).toMatchObject({ single: false });
  });
});

describe("what an Einzeleinsatz refuses before it is expanded", () => {
  it("refuses a second Einsatz", async () => {
    const db = await freshDb();
    const { frameOperationId } = await create(db);

    await expect(
      createIncident(db, { frameOperationId, title: "Zweiter", actor: "chef" }),
    ).rejects.toThrow(
      new ValidationError(
        "Weitere Einsätze gibt es erst nach „Zum Rahmeneinsatz erweitern“.",
      ),
    );
    expect(await listIncidents(db, frameOperationId)).toHaveLength(1);
  });

  it("refuses an Abschnitt", async () => {
    const db = await freshDb();
    const { frameOperationId } = await create(db);

    await expect(
      createSection(db, { frameOperationId, name: "Nord", actor: "chef" }),
    ).rejects.toThrow(
      new ValidationError(
        "Abschnitte gibt es erst nach „Zum Rahmeneinsatz erweitern“.",
      ),
    );
  });
});

describe("closing and reopening an Einzeleinsatz", () => {
  it("closes E 1 and the Einzeleinsatz together, with one entry in the ETB", async () => {
    const db = await freshDb();
    const { frameOperationId } = await create(db);

    await closeFrameOperation(db, frameOperationId, "anna");

    expect((await getFrameOperation(db, frameOperationId))?.status).toBe(
      "closed",
    );
    expect((await listIncidents(db, frameOperationId))[0].status).toBe(
      "closed",
    );
    expect(
      (await listEntries(db, frameOperationId)).slice(1).map((e) => e.text),
    ).toEqual(["Einsatz abgeschlossen: Brand Gartenhaus"]);
  });

  it("reopens E 1 with it", async () => {
    const db = await freshDb();
    const { frameOperationId } = await create(db);
    await closeFrameOperation(db, frameOperationId, "anna");

    await reopenFrameOperation(db, frameOperationId, "anna");

    expect((await getFrameOperation(db, frameOperationId))?.status).toBe(
      "active",
    );
    expect((await listIncidents(db, frameOperationId))[0].status).toBe("open");
    expect(
      (await listEntries(db, frameOperationId)).slice(2).map((e) => e.text),
    ).toEqual(["Einsatz wieder geöffnet: Brand Gartenhaus"]);
  });
});

describe("expandToFrameOperation", () => {
  it("turns the Einzeleinsatz into a Rahmeneinsatz with E 1, recorded in the Rahmen-ETB and the Protokoll", async () => {
    const db = await freshDb();
    const { frameOperationId } = await create(db);

    await expandToFrameOperation(db, frameOperationId, "anna");

    const expanded = await getFrameOperation(db, frameOperationId);
    expect(expanded?.kind).toBe("frame");
    expect(expanded?.expandedAt).toBeInstanceOf(Date);
    expect((await listEntries(db, frameOperationId)).at(-1)).toMatchObject({
      type: "rahmeneinsatz-erweitert",
      text: EXPANDED_ENTRY_TEXT,
      author: "anna",
    });
    expect((await listLogEntries(db, frameOperationId)).at(-1)).toMatchObject({
      kind: "zum-rahmeneinsatz-erweitert",
      actor: "anna",
    });
  });

  it("then allows Abschnitte and E 2 with the usual texts", async () => {
    const db = await freshDb();
    const { frameOperationId } = await create(db);
    await expandToFrameOperation(db, frameOperationId, "anna");

    await createSection(db, { frameOperationId, name: "Nord", actor: "anna" });
    const second = await createIncident(db, {
      frameOperationId,
      title: "Zweiter",
      actor: "anna",
    });

    expect(second.number).toBe(2);
    expect((await listEntries(db, frameOperationId)).at(-1)?.text).toBe(
      "Einsatz 2 eröffnet: Zweiter",
    );
  });

  it("changes nothing a second time or for a Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { frameOperationId } = await create(db);
    const frame = await createFrameOperation(db, { name: "Marathon" });

    await expandToFrameOperation(db, frameOperationId, "anna");
    await expandToFrameOperation(db, frameOperationId, "anna");
    await expandToFrameOperation(db, frame.id, "anna");

    expect(
      (await listEntries(db, frameOperationId)).filter(
        (e) => e.type === "rahmeneinsatz-erweitert",
      ),
    ).toHaveLength(1);
    expect(await listEntries(db, frame.id)).toHaveLength(1);
  });

  it("refuses a closed Einzeleinsatz", async () => {
    const db = await freshDb();
    const { frameOperationId } = await create(db);
    await closeFrameOperation(db, frameOperationId, "anna");

    await expect(
      expandToFrameOperation(db, frameOperationId, "anna"),
    ).rejects.toThrow(
      new ValidationError("Der Rahmeneinsatz ist abgeschlossen."),
    );
    expect((await getFrameOperation(db, frameOperationId))?.kind).toBe(
      "single",
    );
  });
});

describe("the mark of an expansion", () => {
  it("is not set on an Einzeleinsatz or a Rahmeneinsatz created as one", async () => {
    const db = await freshDb();
    const { frameOperationId } = await create(db);
    const frame = await createFrameOperation(db, { name: "Marathon" });

    expect(
      (await getFrameOperation(db, frameOperationId))?.expandedAt,
    ).toBeNull();
    expect((await getFrameOperation(db, frame.id))?.expandedAt).toBeNull();
  });

  it("is set together with the kind, not before", async () => {
    const db = await freshDb();
    const { frameOperationId } = await create(db);

    await expect(
      db.query(
        "UPDATE frame_operations SET expanded_at = now() WHERE id = $1",
        [frameOperationId],
      ),
    ).rejects.toThrow(/frame_operations_expanded_check/);
  });
});
