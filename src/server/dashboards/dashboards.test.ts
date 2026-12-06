import { beforeEach, describe, expect, it } from "vitest";
import { INVALID_LAYOUT, STANDARD_LAYOUT } from "@/dashboard/layout";
import type { Db } from "@/server/db/db";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { freshDb } from "@/test/db";
import {
  createDashboard,
  DASHBOARD_NOT_FOUND,
  deleteDashboard,
  getDashboard,
  listDashboards,
  saveDashboard,
} from "./dashboards";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});

const standard = async () => (await listDashboards(db))[0];
const ONE_CLOCK = {
  widgets: [{ id: "uhr-1", kind: "uhr", x: 0, y: 0, w: 4, h: 2 }],
};

describe("the Standard dashboard", () => {
  it("comes with the migration and has the Standard layout of the app", async () => {
    const dashboards = await listDashboards(db);
    expect(dashboards).toHaveLength(1);
    expect(dashboards[0]).toMatchObject({
      name: "Standard",
      standard: true,
      layout: STANDARD_LAYOUT,
    });
  });

  it("cannot be deleted, not even past the app", async () => {
    const { id } = await standard();
    await expect(deleteDashboard(db, { id, actor: "anna" })).rejects.toThrow(
      "Das Dashboard „Standard“ lässt sich nicht löschen.",
    );
    await expect(
      db.query("DELETE FROM dashboards WHERE id = $1", [id]),
    ).rejects.toThrow(/nicht löschen/);
  });
});

describe("createDashboard", () => {
  it("starts with the Standard layout of the app and logs it", async () => {
    const created = await createDashboard(db, {
      name: "  Wand ELW ",
      actor: "anna",
    });
    expect(created).toMatchObject({
      name: "Wand ELW",
      standard: false,
      layout: STANDARD_LAYOUT,
      updatedBy: "anna",
    });
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "dashboard-angelegt",
      actor: "anna",
      text: "Dashboard „Wand ELW“ angelegt",
    });
  });

  it("copies the layout of another dashboard", async () => {
    const source = await createDashboard(db, { name: "A", actor: "anna" });
    await saveDashboard(db, {
      id: source.id,
      name: "A",
      layout: ONE_CLOCK,
      actor: "anna",
    });
    const copy = await createDashboard(db, {
      name: "B",
      copyOf: source.id,
      actor: "anna",
    });
    expect(copy.layout.widgets.map((w) => w.id)).toEqual(["uhr-1"]);
  });

  it.each([
    ["a blank name", { name: " " }, "Der Name darf nicht leer sein."],
    [
      "a long name",
      { name: "x".repeat(61) },
      "Der Name darf höchstens 60 Zeichen lang sein.",
    ],
    [
      "the name of another one, in other case",
      { name: "standard" },
      "Ein Dashboard mit diesem Namen gibt es schon.",
    ],
    [
      "an unknown dashboard to copy",
      { name: "C", copyOf: "00000000-0000-4000-8000-000000000000" },
      DASHBOARD_NOT_FOUND,
    ],
    ["a copy of no UUID", { name: "C", copyOf: "x" }, DASHBOARD_NOT_FOUND],
  ])("rejects %s", async (_, input, message) => {
    await expect(
      createDashboard(db, { ...input, actor: "anna" }),
    ).rejects.toThrow(message);
    expect(await listDashboards(db)).toHaveLength(1);
  });
});

describe("saveDashboard", () => {
  it("stores the checked layout and the name, and logs the change", async () => {
    const { id } = await standard();
    const saved = await saveDashboard(db, {
      id,
      name: "Standard",
      layout: ONE_CLOCK,
      actor: "bert",
    });
    expect(saved.layout.widgets).toEqual([
      { ...ONE_CLOCK.widgets[0], settings: {} },
    ]);
    expect(await getDashboard(db, id)).toEqual(saved);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "dashboard-geändert",
      actor: "bert",
      text: "Dashboard „Standard“ geändert",
    });
  });

  it("names the old and the new name in the log when renamed", async () => {
    const { id } = await createDashboard(db, { name: "A", actor: "anna" });
    await saveDashboard(db, { id, name: "B", layout: ONE_CLOCK, actor: "x" });
    expect((await listSystemLogEntries(db))[0].text).toBe(
      "Dashboard „A“ geändert, jetzt „B“",
    );
  });

  it.each([
    ["an invalid layout", { layout: { widgets: "x" } }, INVALID_LAYOUT],
    ["a blank name", { name: "" }, "Der Name darf nicht leer sein."],
    [
      "an unknown dashboard",
      { id: "00000000-0000-4000-8000-000000000000" },
      DASHBOARD_NOT_FOUND,
    ],
  ])("rejects %s", async (_, input, message) => {
    const { id } = await standard();
    await expect(
      saveDashboard(db, {
        id,
        name: "Standard",
        layout: ONE_CLOCK,
        actor: "x",
        ...input,
      }),
    ).rejects.toThrow(message);
    expect((await standard()).layout).toEqual(STANDARD_LAYOUT);
  });

  it("rejects the name of another dashboard", async () => {
    const { id } = await createDashboard(db, { name: "A", actor: "anna" });
    await expect(
      saveDashboard(db, {
        id,
        name: "Standard",
        layout: ONE_CLOCK,
        actor: "x",
      }),
    ).rejects.toThrow("Ein Dashboard mit diesem Namen gibt es schon.");
  });
});

describe("deleteDashboard", () => {
  it("deletes another dashboard and logs it", async () => {
    const { id } = await createDashboard(db, { name: "A", actor: "anna" });
    await deleteDashboard(db, { id, actor: "bert" });
    expect(await getDashboard(db, id)).toBeNull();
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "dashboard-gelöscht",
      actor: "bert",
      text: "Dashboard „A“ gelöscht",
    });
  });

  it("rejects an unknown dashboard", async () => {
    await expect(
      deleteDashboard(db, { id: "nope", actor: "x" }),
    ).rejects.toThrow(DASHBOARD_NOT_FOUND);
  });
});

describe("listDashboards", () => {
  it("lists Standard first, then by name", async () => {
    await createDashboard(db, { name: "zelt", actor: "a" });
    await createDashboard(db, { name: "Anhänger", actor: "a" });
    expect((await listDashboards(db)).map((d) => d.name)).toEqual([
      "Standard",
      "Anhänger",
      "zelt",
    ]);
  });

  it("shows a stored layout it no longer understands as empty", async () => {
    const { id } = await standard();
    await db.query(
      `UPDATE dashboards SET layout = '{"widgets": [{"kind": "alt"}]}' WHERE id = $1`,
      [id],
    );
    expect((await getDashboard(db, id))?.layout).toEqual({ widgets: [] });
  });
});
