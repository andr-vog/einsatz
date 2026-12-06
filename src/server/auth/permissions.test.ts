import { describe, expect, it } from "vitest";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { freshDb } from "@/test/db";
import { assignMember } from "./frame-operation-members";
import {
  hasRight,
  mayWorkInFrameOperation,
  type Right,
  ROLES,
  roleLabel,
} from "./permissions";
import { insertUser, type Role } from "./users";

const MATRIX: Record<Right, Role[]> = {
  "nutzer-verwalten": ["admin"],
  "systemprotokoll-lesen": ["admin"],
  "einstellungen-ändern": ["admin"],
  "stammdaten-pflegen": ["admin", "fuehrung"],
  "helfer-verwalten": ["admin", "fuehrung"],
  "einsätze-führen": ["admin", "fuehrung"],
  "einsätze-mitarbeiten": ["admin", "fuehrung", "mitarbeit"],
};

describe("hasRight", () => {
  for (const [right, roles] of Object.entries(MATRIX) as [Right, Role[]][]) {
    for (const role of ROLES) {
      const allowed = roles.includes(role);
      it(`${allowed ? "grants" : "refuses"} ${right} to ${role}`, () => {
        expect(hasRight(role, right)).toBe(allowed);
      });
    }
  }

  it("gives Einsatzleiter mobil no right in the full application", () => {
    expect(
      (Object.keys(MATRIX) as Right[]).filter((r) =>
        hasRight("einsatzleiter_mobil", r),
      ),
    ).toEqual([]);
  });

  it("gives Helfer no right in the full application", () => {
    expect(
      (Object.keys(MATRIX) as Right[]).filter((r) => hasRight("helfer", r)),
    ).toEqual([]);
  });
});

describe("roleLabel", () => {
  it("names every role in German", () => {
    expect(ROLES.map(roleLabel)).toEqual([
      "Admin",
      "Führung",
      "Mitarbeit",
      "Einsatzleiter mobil",
      "Helfer",
    ]);
  });
});

describe("mayWorkInFrameOperation", () => {
  async function setup() {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const user = (role: Role) =>
      insertUser(db, {
        username: `${role}-${Math.random()}`,
        passwordHash: "x",
        role,
      });
    return { db, op, user };
  }

  it("lets Admin and Führung work in every Rahmeneinsatz", async () => {
    const { db, op, user } = await setup();
    for (const role of ["admin", "fuehrung"] as const) {
      expect(await mayWorkInFrameOperation(db, await user(role), op.id)).toBe(
        true,
      );
    }
  });

  it("lets Mitarbeit work only in an Rahmeneinsatz it is assigned to", async () => {
    const { db, op, user } = await setup();
    const other = await insertFrameOperation(db, {
      name: "B",
      description: null,
    });
    const helper = await user("mitarbeit");
    expect(await mayWorkInFrameOperation(db, helper, op.id)).toBe(false);

    await assignMember(db, op.id, helper.id, "lead");

    expect(await mayWorkInFrameOperation(db, helper, op.id)).toBe(true);
    expect(await mayWorkInFrameOperation(db, helper, other.id)).toBe(false);
  });

  it("refuses Einsatzleiter mobil and a malformed Rahmeneinsatz-ID", async () => {
    const { db, op, user } = await setup();
    expect(
      await mayWorkInFrameOperation(
        db,
        await user("einsatzleiter_mobil"),
        op.id,
      ),
    ).toBe(false);
    expect(
      await mayWorkInFrameOperation(db, await user("mitarbeit"), "kein-uuid"),
    ).toBe(false);
  });
});
