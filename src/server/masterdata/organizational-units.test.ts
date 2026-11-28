import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  createOrganizationalUnit,
  listOrganizationalUnits,
  setOrganizationalUnitActive,
  updateOrganizationalUnit,
} from "./organizational-units";

const OV = { name: "OV Musterstadt", kind: "ortsverein" } as const;

describe("createOrganizationalUnit", () => {
  it("creates an active Gliederung and records it in the Systemprotokoll", async () => {
    const db = await freshDb();

    const unit = await createOrganizationalUnit(
      db,
      { name: "  OV Musterstadt ", kind: "ortsverein" },
      "admin",
    );

    expect(unit).toMatchObject({ ...OV, active: true });
    expect(await listOrganizationalUnits(db)).toEqual([unit]);
    expect(await listSystemLogEntries(db)).toMatchObject([
      {
        kind: "gliederung-angelegt",
        actor: "admin",
        text: "Gliederung „OV Musterstadt“ (Ortsverein) angelegt",
      },
    ]);
  });

  it("refuses a name another Gliederung has, ignoring case", async () => {
    const db = await freshDb();
    await createOrganizationalUnit(db, OV, "admin");
    await expect(
      createOrganizationalUnit(
        db,
        { name: "ov musterstadt", kind: "bereitschaft" },
        "admin",
      ),
    ).rejects.toThrow(
      new ValidationError("Die Gliederung „ov musterstadt“ gibt es schon."),
    );
    expect(await listOrganizationalUnits(db)).toHaveLength(1);
  });

  it.each([
    [
      { name: " ", kind: "seg" },
      "Der Name der Gliederung darf nicht leer sein.",
    ],
    [{ name: "x".repeat(201), kind: "seg" }, /höchstens 200 Zeichen/],
    [{ name: "SEG", kind: "zug" }, "Ungültige Art der Gliederung."],
  ])("refuses %o", async (input, message) => {
    const db = await freshDb();
    await expect(
      createOrganizationalUnit(db, input as never, "admin"),
    ).rejects.toThrow(message);
  });
});

describe("listOrganizationalUnits", () => {
  it("sorts by name, ignoring case", async () => {
    const db = await freshDb();
    for (const name of ["SEG Transport", "bereitschaft 2", "OV Nord"]) {
      await createOrganizationalUnit(db, { name, kind: "sonstige" }, "admin");
    }
    expect((await listOrganizationalUnits(db)).map((u) => u.name)).toEqual([
      "bereitschaft 2",
      "OV Nord",
      "SEG Transport",
    ]);
  });
});

describe("updateOrganizationalUnit", () => {
  it("changes name and kind and records what changed", async () => {
    const db = await freshDb();
    const unit = await createOrganizationalUnit(db, OV, "admin");

    await updateOrganizationalUnit(
      db,
      unit.id,
      { name: "Bereitschaft Musterstadt", kind: "bereitschaft" },
      "bert",
    );

    expect((await listOrganizationalUnits(db))[0]).toMatchObject({
      name: "Bereitschaft Musterstadt",
      kind: "bereitschaft",
    });
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "gliederung-geändert",
      actor: "bert",
      text: "Gliederung „OV Musterstadt“ geändert: Name „Bereitschaft Musterstadt“, Art Bereitschaft",
    });
  });

  it("records nothing when nothing changed", async () => {
    const db = await freshDb();
    const unit = await createOrganizationalUnit(db, OV, "admin");
    await updateOrganizationalUnit(db, unit.id, OV, "admin");
    expect(await listSystemLogEntries(db)).toHaveLength(1);
  });

  it("refuses an unknown Gliederung", async () => {
    const db = await freshDb();
    await expect(
      updateOrganizationalUnit(db, randomUUID(), OV, "admin"),
    ).rejects.toThrow(new ValidationError("Gliederung nicht gefunden."));
  });
});

describe("setOrganizationalUnitActive", () => {
  it("deactivates and reactivates, recording each", async () => {
    const db = await freshDb();
    const unit = await createOrganizationalUnit(db, OV, "admin");

    await setOrganizationalUnitActive(db, unit.id, false, "admin");
    expect((await listOrganizationalUnits(db))[0].active).toBe(false);
    await setOrganizationalUnitActive(db, unit.id, false, "admin");
    await setOrganizationalUnitActive(db, unit.id, true, "admin");

    expect(
      (await listSystemLogEntries(db)).map((e) => [e.kind, e.text]),
    ).toEqual([
      ["gliederung-reaktiviert", "Gliederung „OV Musterstadt“ reaktiviert"],
      ["gliederung-deaktiviert", "Gliederung „OV Musterstadt“ deaktiviert"],
      [
        "gliederung-angelegt",
        "Gliederung „OV Musterstadt“ (Ortsverein) angelegt",
      ],
    ]);
  });
});

describe("a Gliederung in the database", () => {
  it("cannot be deleted or emptied", async () => {
    const db = await freshDb();
    await createOrganizationalUnit(db, OV, "admin");
    for (const sql of [
      "DELETE FROM organizational_units",
      "TRUNCATE organizational_units CASCADE",
    ]) {
      await expect(db.query(sql)).rejects.toThrow(/nicht löschen/);
    }
    expect(await listOrganizationalUnits(db)).toHaveLength(1);
  });
});
