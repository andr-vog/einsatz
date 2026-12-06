import { describe, expect, it } from "vitest";
import { authenticate } from "@/server/auth/login";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import { freshDb } from "@/test/db";
import { createHelfer, setHelferActive } from "./helfer";
import {
  attendanceOf,
  createRegistrationCode,
  currentRegistrationCode,
  frameOperationOfCode,
  markPresent,
  presenceOf,
  REGISTRATION_CODE_INVALID,
  registerHelfer,
  registrationUnits,
  resolveRegistration,
  revokeRegistrationCode,
} from "./registration";

const PASSWORD = "ein-gutes-langes-passwort";

async function setup(db: Db) {
  const unit = await createOrganizationalUnit(
    db,
    { name: "OV Steinheim", kind: "ortsverein", abbreviation: "STM" },
    "admin",
  );
  await createOrganizationalUnit(
    db,
    { name: "OV ohne Kürzel", kind: "ortsverein" },
    "admin",
  );
  const op = await createFrameOperation(db, { name: "Stadtlauf" });
  const { code } = await createRegistrationCode(db, op.id, "fuehrung");
  return { unit, op, code };
}

const vico = (unitId: string, password = PASSWORD) => ({
  firstName: "Vico",
  lastName: "Vogelgesang",
  organizationalUnitId: unitId,
  password,
});

describe("Registrierungs-QR", () => {
  it("is shown again, replaced by a new one and revoked", async () => {
    const db = await freshDb();
    const { op, code } = await setup(db);

    expect(await currentRegistrationCode(db, op.id)).toMatchObject({ code });
    expect(await frameOperationOfCode(db, code)).toEqual({
      id: op.id,
      name: "Stadtlauf",
    });

    const { code: second } = await createRegistrationCode(db, op.id, "chef");
    expect(second).not.toBe(code);
    expect(await frameOperationOfCode(db, code)).toBeNull();

    await revokeRegistrationCode(db, op.id, "chef");
    expect(await frameOperationOfCode(db, second)).toBeNull();
    expect(await currentRegistrationCode(db, op.id)).toBeNull();
    await expect(revokeRegistrationCode(db, op.id, "chef")).rejects.toThrow(
      "keinen gültigen",
    );
    expect(
      (await listLogEntries(db, op.id)).map((e) => e.kind).slice(-3),
    ).toEqual([
      "registrierungscode-erzeugt",
      "registrierungscode-erzeugt",
      "registrierungscode-widerrufen",
    ]);
  });

  it("ends with the Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op, code } = await setup(db);
    await closeFrameOperation(db, op.id, "chef");

    expect(await frameOperationOfCode(db, code)).toBeNull();
    expect(await currentRegistrationCode(db, op.id)).toBeNull();
    await expect(createRegistrationCode(db, op.id, "chef")).rejects.toThrow();
  });

  it("offers only active units with a Kürzel", async () => {
    const db = await freshDb();
    await setup(db);
    expect((await registrationUnits(db)).map((u) => u.abbreviation)).toEqual([
      "STM",
    ]);
  });
});

describe("registerHelfer", () => {
  it("creates an account with access that is present at once", async () => {
    const db = await freshDb();
    const { unit, op, code } = await setup(db);

    expect(await registerHelfer(db, code, vico(unit.id))).toMatchObject({
      kind: "neu",
      username: "STMVicoVogelgesang",
    });

    expect(
      await authenticate(db, "STMVicoVogelgesang", PASSWORD),
    ).toMatchObject({ role: "helfer", hasAccess: true });
    expect((await attendanceOf(db, op.id)).present).toMatchObject([
      {
        displayName: "Vico Vogelgesang (STM)",
        username: "STMVicoVogelgesang",
        newlyRegistered: true,
      },
    ]);
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "helfer-registriert",
      actor: "STMVicoVogelgesang",
      text: "Vico Vogelgesang (STM) hat sich registriert und ist anwesend",
    });
  });

  it("refuses an unknown code, a weak password and a unit without Kürzel", async () => {
    const db = await freshDb();
    const { unit, code } = await setup(db);
    const [, noAbbreviation] = await db
      .query<{ id: string }>(
        "SELECT id FROM organizational_units ORDER BY abbreviation NULLS LAST",
      )
      .then((r) => r.rows);

    await expect(registerHelfer(db, "falsch", vico(unit.id))).rejects.toThrow(
      REGISTRATION_CODE_INVALID,
    );
    await expect(
      registerHelfer(db, code, vico(unit.id, "kurz")),
    ).rejects.toThrow();
    await expect(
      registerHelfer(db, code, vico(noAbbreviation.id)),
    ).rejects.toThrow("noch kein Kürzel");
  });

  it("sends someone who already has access to the login", async () => {
    const db = await freshDb();
    const { unit, code } = await setup(db);
    await registerHelfer(db, code, vico(unit.id));

    await expect(
      registerHelfer(db, code, {
        ...vico(unit.id, "noch-ein-langes-passwort"),
        firstName: "vico",
      }),
    ).rejects.toThrow("Bitte mit „STMVicoVogelgesang“ anmelden");
  });

  it("lets a pre-created Helfer wait for the Führung, who confirms", async () => {
    const db = await freshDb();
    const { unit, op, code } = await setup(db);
    const { id } = await createHelfer(
      db,
      {
        firstName: "Vico",
        lastName: "Vogelgesang",
        organizationalUnitId: unit.id,
        email: null,
      },
      "fuehrung",
    );

    expect(await registerHelfer(db, code, vico(unit.id))).toEqual({
      kind: "zuordnung",
      username: "STMVicoVogelgesang",
    });
    expect(await authenticate(db, "STMVicoVogelgesang", PASSWORD)).toBeNull();
    await expect(registerHelfer(db, code, vico(unit.id))).rejects.toThrow(
      "wartet schon",
    );

    const { pending, present } = await attendanceOf(db, op.id);
    expect(present).toEqual([]);
    expect(pending).toMatchObject([
      { displayName: "Vico Vogelgesang (STM)", username: "STMVicoVogelgesang" },
    ]);

    await resolveRegistration(db, op.id, pending[0].id, true, "chef");

    expect(
      await authenticate(db, "STMVicoVogelgesang", PASSWORD),
    ).toMatchObject({ id, hasAccess: true });
    const after = await attendanceOf(db, op.id);
    expect(after.pending).toEqual([]);
    expect(after.present).toMatchObject([
      { userId: id, newlyRegistered: false },
    ]);
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "registrierung-bestätigt",
      actor: "chef",
    });
    await expect(
      resolveRegistration(db, op.id, pending[0].id, true, "chef"),
    ).rejects.toThrow("wartet nicht mehr");
  });

  it("keeps the account without access when the Führung refuses", async () => {
    const db = await freshDb();
    const { unit, op, code } = await setup(db);
    await createHelfer(
      db,
      {
        firstName: "Vico",
        lastName: "Vogelgesang",
        organizationalUnitId: unit.id,
        email: null,
      },
      "fuehrung",
    );
    await registerHelfer(db, code, vico(unit.id));
    const [claim] = (await attendanceOf(db, op.id)).pending;

    await resolveRegistration(db, op.id, claim.id, false, "chef");

    expect(await authenticate(db, "STMVicoVogelgesang", PASSWORD)).toBeNull();
    expect(await attendanceOf(db, op.id)).toEqual({
      pending: [],
      present: [],
    });
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "registrierung-abgelehnt",
      text: "Registrierung als Vico Vogelgesang (STM) abgelehnt",
    });
  });

  it("refuses the name of a deactivated Helfer", async () => {
    const db = await freshDb();
    const { unit, code } = await setup(db);
    const { id } = await createHelfer(
      db,
      {
        firstName: "Vico",
        lastName: "Vogelgesang",
        organizationalUnitId: unit.id,
        email: null,
      },
      "fuehrung",
    );
    await setHelferActive(db, id, false, "fuehrung");

    await expect(registerHelfer(db, code, vico(unit.id))).rejects.toThrow(
      "deaktiviert",
    );
  });
});

describe("markPresent", () => {
  it("notes a logged-in Helfer as present, once", async () => {
    const db = await freshDb();
    const { unit, code } = await setup(db);
    const other = await createFrameOperation(db, { name: "Weinfest" });
    const { code: otherCode } = await createRegistrationCode(
      db,
      other.id,
      "chef",
    );
    const result = await registerHelfer(db, code, vico(unit.id));
    const user = {
      id: result.kind === "neu" ? result.userId : "",
      username: "STMVicoVogelgesang",
      role: "helfer",
    };

    expect(await markPresent(db, otherCode, user)).toEqual({
      id: other.id,
      name: "Weinfest",
    });
    await markPresent(db, otherCode, user);

    expect(
      (await listLogEntries(db, other.id)).filter(
        (e) => e.kind === "helfer-anwesend",
      ),
    ).toMatchObject([
      {
        actor: "STMVicoVogelgesang",
        text: "Vico Vogelgesang (STM) ist anwesend",
      },
    ]);
    expect((await attendanceOf(db, other.id)).present).toMatchObject([
      { newlyRegistered: false },
    ]);
    await expect(
      markPresent(db, otherCode, { ...user, role: "fuehrung" }),
    ).rejects.toThrow("nur Helfer");
    await expect(markPresent(db, "falsch", user)).rejects.toThrow(
      REGISTRATION_CODE_INVALID,
    );
  });
});

describe("presenceOf", () => {
  it("lists the open Rahmeneinsätze a Helfer is present in", async () => {
    const db = await freshDb();
    const { unit, op, code } = await setup(db);
    const result = await registerHelfer(db, code, vico(unit.id));
    const userId = result.kind === "neu" ? result.userId : "";

    expect(await presenceOf(db, userId)).toMatchObject([
      { id: op.id, name: "Stadtlauf" },
    ]);
    await closeFrameOperation(db, op.id, "chef");
    expect(await presenceOf(db, userId)).toEqual([]);
  });
});
