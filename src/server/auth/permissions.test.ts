import { describe, expect, it } from "vitest";
import { insertOperation } from "@/server/operations/operations";
import { freshDb } from "@/test/db";
import { assignMember } from "./operation-members";
import {
  hasRight,
  mayWorkInOperation,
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
});

describe("roleLabel", () => {
  it("names every role in German", () => {
    expect(ROLES.map(roleLabel)).toEqual([
      "Admin",
      "Führung",
      "Mitarbeit",
      "Einsatzleiter mobil",
    ]);
  });
});

describe("mayWorkInOperation", () => {
  async function setup() {
    const db = await freshDb();
    const op = await insertOperation(db, { name: "Lage", description: null });
    const user = (role: Role) =>
      insertUser(db, {
        username: `${role}-${Math.random()}`,
        passwordHash: "x",
        role,
      });
    return { db, op, user };
  }

  it("lets Admin and Führung work in every Einsatz", async () => {
    const { db, op, user } = await setup();
    for (const role of ["admin", "fuehrung"] as const) {
      expect(await mayWorkInOperation(db, await user(role), op.id)).toBe(true);
    }
  });

  it("lets Mitarbeit work only in an Einsatz it is assigned to", async () => {
    const { db, op, user } = await setup();
    const other = await insertOperation(db, { name: "B", description: null });
    const helper = await user("mitarbeit");
    expect(await mayWorkInOperation(db, helper, op.id)).toBe(false);

    await assignMember(db, op.id, helper.id, "lead");

    expect(await mayWorkInOperation(db, helper, op.id)).toBe(true);
    expect(await mayWorkInOperation(db, helper, other.id)).toBe(false);
  });

  it("refuses Einsatzleiter mobil and a malformed Einsatz-ID", async () => {
    const { db, op, user } = await setup();
    expect(
      await mayWorkInOperation(db, await user("einsatzleiter_mobil"), op.id),
    ).toBe(false);
    expect(
      await mayWorkInOperation(db, await user("mitarbeit"), "kein-uuid"),
    ).toBe(false);
  });
});
