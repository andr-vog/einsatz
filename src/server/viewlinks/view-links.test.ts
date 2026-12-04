import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  createViewLink,
  listViewLinks,
  MAX_VIEW_LINK_HOURS,
  onViewLinkEnded,
  resolveViewAccess,
  revokeAllViewLinks,
  revokeViewLink,
  viewLinkState,
} from "./view-links";

type TestDb = Awaited<ReturnType<typeof freshDb>>;

const T0 = new Date("2026-12-03T10:00:00Z");
const hours = (n: number) => new Date(T0.getTime() + n * 3_600_000);

async function aFrameOperation(db: TestDb) {
  return insertFrameOperation(db, { name: "Hochwasser", description: null });
}

const create = (
  db: TestDb,
  frameOperationId: string,
  over: Partial<Parameters<typeof createViewLink>[1]> = {},
) =>
  createViewLink(db, {
    frameOperationId,
    label: "Leitstelle",
    validHours: MAX_VIEW_LINK_HOURS,
    actor: "anna",
    now: T0,
    ...over,
  });

describe("createViewLink", () => {
  it("creates a named link valid for the chosen hours, by whom and when, and lists it", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);

    const { token, ...link } = await create(db, op.id, { validHours: 12 });

    expect(token.length).toBeGreaterThanOrEqual(22);
    expect(link).toMatchObject({
      frameOperationId: op.id,
      label: "Leitstelle",
      createdBy: "anna",
      expiresAt: hours(12),
      revokedAt: null,
      revokedBy: null,
    });
    expect(await listViewLinks(db, op.id)).toEqual([link]);
  });

  it("keeps only a hash of the token", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const { token } = await create(db, op.id);

    const { rows } = await db.query<Record<string, unknown>>(
      "SELECT * FROM view_links",
    );
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(rows[0].token_hash).toBe(
      createHash("sha256").update(token).digest("hex"),
    );
  });

  it("gives each link a distinct token", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const a = await create(db, op.id);
    const b = await create(db, op.id);
    expect(a.token).not.toBe(b.token);
  });

  it("refuses more than 7 days, less than an hour, or no whole number of hours", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    for (const validHours of [MAX_VIEW_LINK_HOURS + 1, 0, 1.5, Number.NaN]) {
      await expect(create(db, op.id, { validHours })).rejects.toThrow(
        new ValidationError("Ein Ansichtslink gilt 1 bis 168 Stunden."),
      );
    }
    expect(await listViewLinks(db, op.id)).toEqual([]);
  });

  it("refuses a closed Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await closeFrameOperation(db, op.id, "anna");

    await expect(create(db, op.id)).rejects.toBeInstanceOf(ValidationError);
  });

  it("records it in the technisches Einsatzprotokoll, not in the ETB", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await create(db, op.id, { validHours: 24 });

    expect(await listLogEntries(db, op.id)).toEqual([
      expect.objectContaining({
        kind: "ansichtslink-erzeugt",
        actor: "anna",
        text: "Ansichtslink „Leitstelle“ erzeugt, gültig bis 04.12.26, 11:00",
      }),
    ]);
  });

  it("allows a blank label", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const link = await create(db, op.id, { label: "" });
    expect(link.label).toBe("");
  });
});

describe("listViewLinks", () => {
  it("lists the links of one Rahmeneinsatz, oldest first, revoked ones too", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const other = await aFrameOperation(db);
    const first = await create(db, op.id, { label: "erster" });
    await create(db, op.id, { label: "zweiter", now: hours(1) });
    await create(db, other.id, { label: "fremd" });
    await revokeViewLink(db, op.id, first.id, "bernd");

    expect((await listViewLinks(db, op.id)).map((l) => l.label)).toEqual([
      "erster",
      "zweiter",
    ]);
  });
});

describe("viewLinkState", () => {
  it("is gültig until it expires or is revoked", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const link = await create(db, op.id, { validHours: 2 });

    expect(viewLinkState(link, hours(1))).toBe("gültig");
    expect(viewLinkState(link, hours(2))).toBe("abgelaufen");
    expect(viewLinkState({ ...link, revokedAt: hours(1) }, hours(1.5))).toBe(
      "widerrufen",
    );
  });
});

describe("resolveViewAccess", () => {
  it("gives access with a valid token of an open Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const { token } = await create(db, op.id, { now: new Date() });

    expect(await resolveViewAccess(db, token)).toEqual({
      frameOperationId: op.id,
    });
    expect(await resolveViewAccess(db, "nope")).toBeNull();
  });

  it("refuses an expired link", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const { token } = await create(db, op.id, {
      validHours: 1,
      now: new Date(Date.now() - 2 * 3_600_000),
    });

    expect(await resolveViewAccess(db, token)).toBeNull();
  });

  it("refuses a revoked link and leaves the others valid", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const a = await create(db, op.id, { now: new Date() });
    const b = await create(db, op.id, { now: new Date() });

    await revokeViewLink(db, op.id, a.id, "bernd");

    expect(await resolveViewAccess(db, a.token)).toBeNull();
    expect(await resolveViewAccess(db, b.token)).toEqual({
      frameOperationId: op.id,
    });
  });

  it("refuses every link once the Rahmeneinsatz is closed", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const { token } = await create(db, op.id, { now: new Date() });

    await closeFrameOperation(db, op.id, "anna");

    expect(await resolveViewAccess(db, token)).toBeNull();
  });
});

describe("revokeViewLink", () => {
  it("revokes the link by whom and when, keeps it listed, and records it", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const link = await create(db, op.id);

    await revokeViewLink(db, op.id, link.id, "bernd");

    const [revoked] = await listViewLinks(db, op.id);
    expect(revoked).toMatchObject({ id: link.id, revokedBy: "bernd" });
    expect(revoked.revokedAt).toBeInstanceOf(Date);
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "ansichtslink-widerrufen",
      actor: "bernd",
      text: "Ansichtslink „Leitstelle“ widerrufen",
    });
  });

  it("refuses a link of another Rahmeneinsatz, an unknown one and one already revoked", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const other = await aFrameOperation(db);
    const link = await create(db, op.id);

    await expect(
      revokeViewLink(db, other.id, link.id, "bernd"),
    ).rejects.toThrow(new ValidationError("Ansichtslink nicht gefunden."));
    await revokeViewLink(db, op.id, link.id, "bernd");
    await expect(revokeViewLink(db, op.id, link.id, "bernd")).rejects.toThrow(
      new ValidationError("Der Ansichtslink ist schon widerrufen."),
    );
    await expect(
      revokeViewLink(db, op.id, "00000000-0000-0000-0000-000000000000", "x"),
    ).rejects.toThrow(new ValidationError("Ansichtslink nicht gefunden."));
  });
});

describe("revokeAllViewLinks", () => {
  it("revokes the links of one Rahmeneinsatz that are not yet revoked", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const other = await aFrameOperation(db);
    const earlier = await create(db, op.id);
    await revokeViewLink(db, op.id, earlier.id, "bernd");
    await create(db, op.id, { now: hours(1) });
    const foreign = await create(db, other.id);

    await revokeAllViewLinks(db, op.id, "anna");

    expect((await listViewLinks(db, op.id)).map((l) => l.revokedBy)).toEqual([
      "bernd",
      "anna",
    ]);
    const { token: _, ...foreignLink } = foreign;
    expect(await listViewLinks(db, other.id)).toEqual([foreignLink]);
  });
});

describe("onViewLinkEnded", () => {
  it("ends the Live-Verbindungen of a revoked Ansichtslink at once, not those of another", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const link = await create(db, op.id);
    const other = await create(db, op.id, { label: "Presse" });
    const ended: string[] = [];
    onViewLinkEnded(link.token, op.id, () => ended.push("Leitstelle"));
    const off = onViewLinkEnded(other.token, op.id, () => ended.push("Presse"));

    await revokeViewLink(db, op.id, link.id, "anna");
    expect(ended).toEqual(["Leitstelle"]);

    off();
    await revokeViewLink(db, op.id, other.id, "anna");
    expect(ended).toEqual(["Leitstelle"]);
  });

  it("ends nothing when the revocation fails", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const link = await create(db, op.id);
    await revokeViewLink(db, op.id, link.id, "anna");
    let ended = false;
    onViewLinkEnded(link.token, op.id, () => {
      ended = true;
    });

    await expect(revokeViewLink(db, op.id, link.id, "anna")).rejects.toThrow(
      ValidationError,
    );
    expect(ended).toBe(false);
  });
});
