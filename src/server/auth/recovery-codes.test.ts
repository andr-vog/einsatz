import { createHash, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";
import { freshDb } from "@/test/db";
import {
  countRecoveryCodes,
  RECOVERY_CODE_COUNT,
  redeemRecoveryCode,
  replaceRecoveryCodes,
} from "./recovery-codes";
import { insertUser } from "./users";

afterEach(() => {
  vi.unstubAllEnvs();
});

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

  it("stores a keyed hash: worthless without AUTH_ENCRYPTION_KEY and bound to the Nutzer", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const [code] = await replaceRecoveryCodes(db, user.id);
    const { rows } = await db.query<{ code_hash: string }>(
      "SELECT code_hash FROM recovery_codes",
    );
    const plain = createHash("sha256")
      .update(code.replaceAll("-", ""))
      .digest("hex");
    expect(rows.map((r) => r.code_hash)).not.toContain(plain);

    // Kopiert jemand den Hash zu einem anderen Konto, gilt er dort nicht.
    const bert = await insertUser(db, {
      username: "bert",
      passwordHash: "x",
      role: "fuehrung",
    });
    await db.query(
      "INSERT INTO recovery_codes (user_id, code_hash) SELECT $1, code_hash FROM recovery_codes WHERE user_id = $2",
      [bert.id, user.id],
    );
    expect(await redeemRecoveryCode(db, bert.id, code)).toBe(false);

    // Mit einem anderen Schlüssel passt kein Code mehr.
    vi.stubEnv("AUTH_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    expect(await redeemRecoveryCode(db, user.id, code)).toBe(false);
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
