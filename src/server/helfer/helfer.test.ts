import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { authenticate } from "@/server/auth/login";
import { insertSession } from "@/server/auth/sessions";
import { findUserById, insertUser } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { freshDb } from "@/test/db";
import {
  convertToHelfer,
  createHelfer,
  importHelfer,
  listHelfer,
  parseNameLine,
  setHelferActive,
  updateHelfer,
} from "./helfer";

async function steinheim(db: Db, abbreviation: string | null = "STM") {
  return createOrganizationalUnit(
    db,
    { name: "OV Steinheim", kind: "ortsverein", abbreviation },
    "admin",
  );
}

const vico = (unitId: string) => ({
  firstName: "Vico",
  lastName: "Vogelgesang",
  organizationalUnitId: unitId,
});

describe("createHelfer", () => {
  it("creates a Helfer without access, named by the scheme", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);

    const { username } = await createHelfer(db, vico(unit.id), "fuehrung");

    expect(username).toBe("STMVicoVogelgesang");
    expect(await listHelfer(db)).toMatchObject([
      {
        username: "STMVicoVogelgesang",
        displayName: "Vico Vogelgesang (STM)",
        organizationalUnit: "OV Steinheim",
        email: null,
        active: true,
        hasAccess: false,
        invitationUntil: null,
      },
    ]);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "helfer-angelegt",
      actor: "fuehrung",
      text: "Helfer „STMVicoVogelgesang“ (Vico Vogelgesang, OV Steinheim) vorab angelegt",
    });
  });

  it("lets a Helfer without access not sign in", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);
    await createHelfer(db, vico(unit.id), "fuehrung");
    expect(await authenticate(db, "STMVicoVogelgesang", "")).toBeNull();
  });

  it("refuses the same person in the same Gliederung twice", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);
    await createHelfer(db, vico(unit.id), "fuehrung");
    await expect(
      createHelfer(
        db,
        { ...vico(unit.id), firstName: "vico", lastName: "VOGELGESANG" },
        "fuehrung",
      ),
    ).rejects.toThrow("vico VOGELGESANG (STM) gibt es schon.");
  });

  it("adds a digit when the username belongs to another account", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);
    await db.query(
      `INSERT INTO users (id, username, password_hash, role)
       VALUES ($1, 'STMVicoVogelgesang', 'x', 'fuehrung')`,
      [randomUUID()],
    );
    const { username } = await createHelfer(db, vico(unit.id), "fuehrung");
    expect(username).toBe("STMVicoVogelgesang2");
  });

  it("refuses a Gliederung without Kürzel", async () => {
    const db = await freshDb();
    const unit = await steinheim(db, null);
    await expect(createHelfer(db, vico(unit.id), "fuehrung")).rejects.toThrow(
      "„OV Steinheim“ hat noch kein Kürzel.",
    );
  });

  it("refuses an E-Mail address that is none", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);
    await expect(
      createHelfer(db, { ...vico(unit.id), email: "vico" }, "fuehrung"),
    ).rejects.toThrow("„vico“ ist keine E-Mail-Adresse.");
  });
});

describe("parseNameLine", () => {
  it("reads „Nachname, Vorname“ and „Vorname Nachname“", () => {
    expect(parseNameLine("Koch, Stefan")).toEqual({
      firstName: "Stefan",
      lastName: "Koch",
    });
    expect(parseNameLine("  Anna  Lena Müller ")).toEqual({
      firstName: "Anna Lena",
      lastName: "Müller",
    });
    expect(parseNameLine("Koch")).toBeNull();
  });
});

describe("importHelfer", () => {
  it("creates the listed Helfer, skipping known ones and naming unreadable lines", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);
    await createHelfer(db, vico(unit.id), "fuehrung");

    const result = await importHelfer(
      db,
      {
        organizationalUnitId: unit.id,
        text: "Vico Vogelgesang\nKoch, Stefan\n\nMadonna\n",
      },
      "fuehrung",
    );

    expect(result).toEqual({
      created: ["STMStefanKoch"],
      skipped: ["Vico Vogelgesang"],
      unreadable: ["Madonna"],
    });
  });
});

describe("updateHelfer", () => {
  it("changes name and Gliederung but keeps the username", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);
    const other = await createOrganizationalUnit(
      db,
      { name: "OV Großbottwar", kind: "ortsverein", abbreviation: "GRO" },
      "admin",
    );
    const { id } = await createHelfer(db, vico(unit.id), "fuehrung");

    await updateHelfer(
      db,
      id,
      { ...vico(other.id), lastName: "Vogel", email: "vico@example.org" },
      "fuehrung",
    );

    expect(await listHelfer(db)).toMatchObject([
      {
        username: "STMVicoVogelgesang",
        displayName: "Vico Vogel (GRO)",
        email: "vico@example.org",
      },
    ]);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "helfer-geändert",
      text: "Helfer „STMVicoVogelgesang“ geändert: Name Vico Vogel, Gliederung OV Großbottwar, E-Mail geändert",
    });
  });
});

describe("setHelferActive", () => {
  it("deactivates a Helfer and ends his sessions", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);
    const { id } = await createHelfer(db, vico(unit.id), "fuehrung");
    await insertSession(db, {
      token: "t",
      userId: id,
      expiresAt: new Date(Date.now() + 60_000),
    });

    await setHelferActive(db, id, false, "fuehrung");

    expect((await listHelfer(db))[0].active).toBe(false);
    const { rows } = await db.query(
      "SELECT 1 FROM sessions WHERE user_id = $1",
      [id],
    );
    expect(rows).toEqual([]);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "nutzer-deaktiviert",
      text: "Helfer „STMVicoVogelgesang“ deaktiviert",
    });
  });

  it("refuses any other account", async () => {
    const db = await freshDb();
    const id = randomUUID();
    await db.query(
      `INSERT INTO users (id, username, password_hash, role)
       VALUES ($1, 'chef', 'x', 'fuehrung')`,
      [id],
    );
    await expect(setHelferActive(db, id, false, "fuehrung")).rejects.toThrow(
      "Helfer nicht gefunden.",
    );
  });
});

describe("convertToHelfer", () => {
  /** Ein Konto mit alter Rolle, wie Migration 092 es hinterlässt: deaktiviert. */
  async function anOldAccount(
    db: Db,
    username: string,
    role: "mitarbeit" | "einsatzleiter_mobil",
  ): Promise<string> {
    const id = randomUUID();
    await db.query(
      `INSERT INTO users (id, username, password_hash, role, deactivated_at)
       VALUES ($1, $2, 'x', $3, now())`,
      [id, username, role],
    );
    return id;
  }

  it("turns an old Mitarbeit into a Helfer with names, keeping the username, deactivated until someone reactivates it", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);
    const anna = await anOldAccount(db, "anna", "mitarbeit");

    await convertToHelfer(
      db,
      anna,
      { firstName: "Anna", lastName: "Arndt", organizationalUnitId: unit.id },
      "chef",
    );

    expect(await listHelfer(db)).toMatchObject([
      {
        username: "anna",
        displayName: "Anna Arndt (STM)",
        hasAccess: true,
        active: false,
      },
    ]);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "nutzer-rolle-geändert",
      actor: "chef",
      text: "„anna“ in Helfer umgewandelt (Anna Arndt, OV Steinheim)",
    });
    await setHelferActive(db, anna, true, "chef");
    expect(await findUserById(db, anna)).toMatchObject({
      role: "helfer",
      active: true,
    });
  });

  it("turns an old Einsatzleiter mobil into a Helfer, but no other role", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);
    const input = {
      firstName: "Ela",
      lastName: "Mobil",
      organizationalUnitId: unit.id,
    };
    const el = await anOldAccount(db, "el", "einsatzleiter_mobil");
    await convertToHelfer(db, el, input, "chef");
    expect((await findUserById(db, el))?.role).toBe("helfer");

    const chef = await insertUser(db, {
      username: "chef",
      passwordHash: "x",
      role: "fuehrung",
    });
    await expect(
      convertToHelfer(db, chef.id, { ...input, firstName: "Chef" }, "admin"),
    ).rejects.toThrow(
      "Nur Konten mit der alten Rolle Mitarbeit oder Einsatzleiter mobil lassen sich in Helfer umwandeln.",
    );
  });

  it("refuses a name the Gliederung already has as Helfer", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);
    await createHelfer(db, vico(unit.id), "chef");
    const old = await anOldAccount(db, "vico", "mitarbeit");
    await expect(
      convertToHelfer(db, old, vico(unit.id), "chef"),
    ).rejects.toThrow("Vico Vogelgesang (STM) gibt es schon als Helfer.");
  });
});
