import { describe, expect, it } from "vitest";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { endAssignment } from "@/server/helfer/assignments";
import { freshDb } from "@/test/db";
import {
  aDisplayDevice,
  aHelperAccount,
  aLeadAccount,
} from "@/test/patient-device";
import {
  hasRight,
  mayInFrameOperation,
  mayWorkInFrameOperation,
  type Right,
  ROLES,
  roleLabel,
  visibleFrameOperationIds,
  wasLeadingAtClose,
} from "./permissions";
import { insertUser, type Role } from "./users";

const MATRIX: Record<Right, Role[]> = {
  "nutzer-verwalten": ["admin"],
  "systemprotokoll-lesen": ["admin"],
  "einstellungen-ändern": ["admin"],
  "stammdaten-pflegen": ["admin", "fuehrung"],
  "helfer-verwalten": ["admin", "fuehrung"],
  "einsätze-führen": ["admin", "fuehrung"],
  "einsatz-leiten": ["admin", "fuehrung"],
  "einsätze-mitarbeiten": ["admin", "fuehrung"],
  "lage-ansehen": ["admin", "fuehrung"],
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
      "Helfer",
      "Funktionskonto",
    ]);
  });

  it("still names the old roles of deactivated accounts", () => {
    expect([roleLabel("mitarbeit"), roleLabel("einsatzleiter_mobil")]).toEqual([
      "Mitarbeit",
      "Einsatzleiter mobil",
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
    const user = async (role: Role) => ({
      ...(await insertUser(db, {
        username: `${role}-${Math.random()}`,
        passwordHash: "x",
        role,
      })),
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

  it("refuses a malformed Rahmeneinsatz-ID", async () => {
    const { db, op } = await setup();
    const { userId } = await aLeadAccount(db, op.id);
    expect(
      await mayWorkInFrameOperation(
        db,
        { id: userId, role: "helfer" },
        "kein-uuid",
      ),
    ).toBe(false);
  });
});

describe("rights from the Einteilung in the Führung", () => {
  async function setup(fn: "einsatzleitung" | "fuehrungsassistenz") {
    const db = await freshDb();
    const op = await insertFrameOperation(db, { name: "A", description: null });
    const other = await insertFrameOperation(db, {
      name: "B",
      description: null,
    });
    const { userId } = await aLeadAccount(db, op.id, fn);
    const helfer = { id: userId, role: "helfer" as const };
    return { db, op, other, helfer };
  }

  it("refuses a Helfer without Einteilung in the Führung", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, { name: "A", description: null });
    const { userId } = await aHelperAccount(db, op.id);
    const helfer = { id: userId, role: "helfer" as const };
    expect(await mayWorkInFrameOperation(db, helfer, op.id)).toBe(false);
    expect(await visibleFrameOperationIds(db, helfer)).toEqual(new Set());
  });

  it("gives the Einsatzleitung Mitarbeit and leading in its own Rahmeneinsatz only", async () => {
    const { db, op, other, helfer } = await setup("einsatzleitung");
    expect(await mayWorkInFrameOperation(db, helfer, op.id)).toBe(true);
    expect(await mayInFrameOperation(db, helfer, "einsatz-leiten", op.id)).toBe(
      true,
    );
    expect(
      await mayInFrameOperation(db, helfer, "einsätze-führen", op.id),
    ).toBe(false);
    expect(await mayWorkInFrameOperation(db, helfer, other.id)).toBe(false);
    expect(await visibleFrameOperationIds(db, helfer)).toEqual(
      new Set([op.id]),
    );
  });

  it("gives the Führungsassistenz Mitarbeit, but no leading", async () => {
    const { db, op, helfer } = await setup("fuehrungsassistenz");
    expect(await mayWorkInFrameOperation(db, helfer, op.id)).toBe(true);
    expect(await mayInFrameOperation(db, helfer, "einsatz-leiten", op.id)).toBe(
      false,
    );
  });

  it("ends the rights with the Einteilung", async () => {
    const { db, op, helfer } = await setup("einsatzleitung");
    await endAssignment(db, op.id, helfer.id, "anna");
    expect(await mayWorkInFrameOperation(db, helfer, op.id)).toBe(false);
    expect(await visibleFrameOperationIds(db, helfer)).toEqual(new Set());
  });

  it("ends the rights with the Rahmeneinsatz", async () => {
    const { db, op, helfer } = await setup("einsatzleitung");
    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now() WHERE id = $1",
      [op.id],
    );
    expect(await mayWorkInFrameOperation(db, helfer, op.id)).toBe(false);
  });
});

describe("wasLeadingAtClose", () => {
  async function setup() {
    const db = await freshDb();
    const op = await insertFrameOperation(db, { name: "A", description: null });
    const { userId } = await aLeadAccount(db, op.id, "fuehrungsassistenz");
    return { db, op, userId };
  }

  it("holds for whoever was in the Führung until the Rahmeneinsatz closed", async () => {
    const { db, op, userId } = await setup();
    expect(await wasLeadingAtClose(db, userId, op.id)).toBe(false);

    await closeFrameOperation(db, op.id, "anna");

    expect(await wasLeadingAtClose(db, userId, op.id)).toBe(true);
  });

  it("does not hold once the Einteilung ended before the close", async () => {
    const { db, op, userId } = await setup();
    await endAssignment(db, op.id, userId, "anna");

    await closeFrameOperation(db, op.id, "anna");

    expect(await wasLeadingAtClose(db, userId, op.id)).toBe(false);
  });
});

describe("Funktionskonto", () => {
  it("gives a function account no right in the full application", () => {
    expect(
      (Object.keys(MATRIX) as Right[]).filter((r) => hasRight("funktion", r)),
    ).toEqual([]);
  });

  it("lets a display only view the frame operation it is allocated to", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, { name: "A", description: null });
    const other = await insertFrameOperation(db, {
      name: "B",
      description: null,
    });
    const { userId } = await aDisplayDevice(db, op.id);
    const device = { id: userId, role: "funktion" as const };
    expect(await mayInFrameOperation(db, device, "lage-ansehen", op.id)).toBe(
      true,
    );
    expect(
      await mayInFrameOperation(db, device, "einsätze-mitarbeiten", op.id),
    ).toBe(false);
    expect(
      await mayInFrameOperation(db, device, "lage-ansehen", other.id),
    ).toBe(false);
  });

  it("ends a display's view when its frame operation closes", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, { name: "A", description: null });
    const { userId } = await aDisplayDevice(db, op.id);
    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now() WHERE id = $1",
      [op.id],
    );
    expect(
      await mayInFrameOperation(
        db,
        { id: userId, role: "funktion" },
        "lage-ansehen",
        op.id,
      ),
    ).toBe(false);
  });
});
