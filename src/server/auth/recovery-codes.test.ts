import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { freshDb } from "@/test/db";
import {
  countRecoveryCodes,
  RECOVERY_CODE_COUNT,
  redeemRecoveryCode,
  replaceRecoveryCodes,
} from "./recovery-codes";
import { insertUser } from "./users";

async function anna(db: Db) {
  return insertUser(db, {
    username: "anna",
    passwordHash: "x",
    role: "fuehrung",
  });
}

describe("recovery codes", () => {
  it("makes 10 distinct codes, readable as XXXX-XXXX-XX, and stores only their hashes", async () => {
    const db = await freshDb();
    const user = await anna(db);

    const codes = await replaceRecoveryCodes(db, user.id);

    expect(RECOVERY_CODE_COUNT).toBe(10);
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(
        /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{2}$/,
      );
    }
    const { rows } = await db.query<{ code_hash: string }>(
      "SELECT code_hash FROM recovery_codes",
    );
    expect(rows.map((r) => r.code_hash).join()).not.toContain(codes[0]);
    expect(await countRecoveryCodes(db, user.id)).toBe(10);
  });

  it("accepts each code once, however it is typed", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const [code] = await replaceRecoveryCodes(db, user.id);

    expect(
      await redeemRecoveryCode(
        db,
        user.id,
        ` ${code.replaceAll("-", "").toLowerCase()} `,
      ),
    ).toBe(true);
    expect(await redeemRecoveryCode(db, user.id, code)).toBe(false);
    expect(await countRecoveryCodes(db, user.id)).toBe(9);
  });

  it("refuses a code of another Nutzer, a made-up one and anything that is no text", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const other = await insertUser(db, {
      username: "bert",
      passwordHash: "x",
      role: "fuehrung",
    });
    const [code] = await replaceRecoveryCodes(db, other.id);
    await replaceRecoveryCodes(db, user.id);

    expect(await redeemRecoveryCode(db, user.id, code)).toBe(false);
    expect(await redeemRecoveryCode(db, user.id, "AAAA-AAAA-AA")).toBe(false);
    expect(await redeemRecoveryCode(db, user.id, 7 as unknown as string)).toBe(
      false,
    );
  });

  it("replaces all earlier codes, used or not", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const old = await replaceRecoveryCodes(db, user.id);
    await redeemRecoveryCode(db, user.id, old[0]);

    await replaceRecoveryCodes(db, user.id);

    expect(await redeemRecoveryCode(db, user.id, old[1])).toBe(false);
    expect(await countRecoveryCodes(db, user.id)).toBe(10);
  });
});
