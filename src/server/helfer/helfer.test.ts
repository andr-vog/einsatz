import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  assignMember,
  listFrameOperationIdsOfMember,
} from "@/server/auth/frame-operation-members";
import { authenticate } from "@/server/auth/login";
import { findUserBySessionToken, insertSession } from "@/server/auth/sessions";
import { findUserById, insertUser } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { freshDb } from "@/test/db";
import { assignmentBoard } from "./assignments";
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
  it("turns Mitarbeit into a Helfer with names, keeps the username and makes its assignments Führungsassistenz", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);
    const anna = await insertUser(db, {
      username: "anna",
      passwordHash: "x",
      role: "mitarbeit",
    });
    const running = await insertFrameOperation(db, {
      name: "Stadtlauf",
      description: null,
    });
    const closed = await insertFrameOperation(db, {
      name: "Vorbei",
      description: null,
    });
    await assignMember(db, running.id, anna.id, "chef");
    await assignMember(db, closed.id, anna.id, "chef");
    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now() WHERE id = $1",
      [closed.id],
    );
    await insertSession(db, {
      token: "tok",
      userId: anna.id,
      expiresAt: new Date(Date.now() + 3_600_000),
    });

    expect(
      await convertToHelfer(
        db,
        anna.id,
        { firstName: "Anna", lastName: "Arndt", organizationalUnitId: unit.id },
        "chef",
      ),
    ).toEqual({ frameOperationIds: [running.id] });

    expect(await listHelfer(db)).toMatchObject([
      { username: "anna", displayName: "Anna Arndt (STM)", hasAccess: true },
    ]);
    expect(await findUserBySessionToken(db, "tok")).toBeNull();
    expect((await assignmentBoard(db, running.id)).fuehrung).toMatchObject([
      { userId: anna.id, function: "fuehrungsassistenz" },
    ]);
    expect(await listFrameOperationIdsOfMember(db, anna.id)).toEqual([]);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "nutzer-rolle-geändert",
      actor: "chef",
      text: "„anna“ in Helfer umgewandelt (Anna Arndt, OV Steinheim)",
    });
  });

  it("turns Einsatzleiter mobil into a Helfer, but no other role", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);
    const input = {
      firstName: "Ela",
      lastName: "Mobil",
      organizationalUnitId: unit.id,
    };
    const el = await insertUser(db, {
      username: "el",
      passwordHash: "x",
      role: "einsatzleiter_mobil",
    });
    await convertToHelfer(db, el.id, input, "chef");
    expect((await findUserById(db, el.id))?.role).toBe("helfer");

    const chef = await insertUser(db, {
      username: "chef",
      passwordHash: "x",
      role: "fuehrung",
    });
    await expect(
      convertToHelfer(db, chef.id, { ...input, firstName: "Chef" }, "admin"),
    ).rejects.toThrow(
      "Nur Konten mit der Rolle Mitarbeit oder Einsatzleiter mobil lassen sich in Helfer umwandeln.",
    );
  });

  it("refuses a name the Gliederung already has as Helfer", async () => {
    const db = await freshDb();
    const unit = await steinheim(db);
    await createHelfer(db, vico(unit.id), "chef");
    const old = await insertUser(db, {
      username: "vico",
      passwordHash: "x",
      role: "mitarbeit",
    });
    await expect(
      convertToHelfer(db, old.id, vico(unit.id), "chef"),
    ).rejects.toThrow("Vico Vogelgesang (STM) gibt es schon als Helfer.");
  });
});
