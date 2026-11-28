import { generateSync } from "otplib";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import { countRecoveryCodes } from "./recovery-codes";
import {
  confirmTotpEnrollment,
  hasTotp,
  pendingTotpEnrollment,
  startTotpEnrollment,
  totpIssuer,
  verifyUserTotp,
} from "./totp";
import { insertUser } from "./users";

const NOW = new Date("2026-11-28T10:00:00Z");
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const codeAt = (secret: string, when: Date) =>
  generateSync({ secret, epoch: Math.floor(when.getTime() / 1000) });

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

async function enrolledAnna(db: Db) {
  const user = await anna(db);
  const { secret } = await startTotpEnrollment(db, user.id);
  await confirmTotpEnrollment(db, user.id, codeAt(secret, NOW), NOW);
  return { user, secret };
}

describe("totpIssuer", () => {
  it("is TOTP_ISSUER, or „Einsatz (DRK)“ without it", () => {
    vi.stubEnv("TOTP_ISSUER", "");
    expect(totpIssuer()).toBe("Einsatz (DRK)");
    vi.stubEnv("TOTP_ISSUER", "Einsatz Test");
    expect(totpIssuer()).toBe("Einsatz Test");
  });
});

describe("TOTP enrollment", () => {
  it("offers a secret and an otpauth URI with issuer and Nutzername, stored only encrypted", async () => {
    vi.stubEnv("TOTP_ISSUER", "");
    const db = await freshDb();
    const user = await anna(db);

    const { secret, uri } = await startTotpEnrollment(db, user.id);

    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(uri).toMatch(/^otpauth:\/\/totp\/Einsatz%20\(DRK\):anna\?/);
    expect(uri).toContain(`secret=${secret}`);
    const { rows } = await db.query<{ totp_pending_secret: string }>(
      "SELECT totp_pending_secret FROM users WHERE id = $1",
      [user.id],
    );
    expect(rows[0].totp_pending_secret).toMatch(/^v1:/);
    expect(rows[0].totp_pending_secret).not.toContain(secret);
    expect(await hasTotp(db, user.id)).toBe(false);
  });

  it("keeps offering the same pending secret until it is confirmed", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const first = await pendingTotpEnrollment(db, user.id);
    expect(await pendingTotpEnrollment(db, user.id)).toEqual(first);
    await confirmTotpEnrollment(db, user.id, codeAt(first.secret, NOW), NOW);
    expect((await startTotpEnrollment(db, user.id)).secret).not.toBe(
      first.secret,
    );
  });

  it("turns TOTP on once a code confirms it, hands out the recovery codes and records it", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const { secret } = await startTotpEnrollment(db, user.id);

    const codes = await confirmTotpEnrollment(
      db,
      user.id,
      codeAt(secret, NOW),
      NOW,
    );

    expect(codes).toHaveLength(10);
    expect(await hasTotp(db, user.id)).toBe(true);
    expect(await countRecoveryCodes(db, user.id)).toBe(10);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "2fa-eingerichtet",
      actor: "anna",
      text: "Zwei-Faktor-Anmeldung (TOTP) für „anna“ eingerichtet",
    });
  });

  it("keeps TOTP off after a wrong code, and without a started enrollment", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const wrong = new ValidationError(
      "Der Code stimmt nicht. Bitte den aktuellen Code der App eingeben.",
    );
    await expect(
      confirmTotpEnrollment(db, user.id, "123456", NOW),
    ).rejects.toThrow("Die Einrichtung ist nicht gestartet.");
    await startTotpEnrollment(db, user.id);
    await expect(
      confirmTotpEnrollment(db, user.id, "000000", NOW),
    ).rejects.toThrow(wrong);
    expect(await hasTotp(db, user.id)).toBe(false);
  });
});

describe("verifyUserTotp", () => {
  it("accepts the current code and one 30 seconds off, but not further", async () => {
    const db = await freshDb();
    const { user, secret } = await enrolledAnna(db);

    expect(
      await verifyUserTotp(db, user.id, codeAt(secret, at(60)), at(60)),
    ).toBe(true);
    expect(
      await verifyUserTotp(db, user.id, codeAt(secret, at(120)), at(150)),
    ).toBe(true);
    expect(
      await verifyUserTotp(db, user.id, codeAt(secret, at(180)), at(270)),
    ).toBe(false);
  });

  it("accepts each code only once, also within its tolerance", async () => {
    const db = await freshDb();
    const { user, secret } = await enrolledAnna(db);
    const code = codeAt(secret, at(60));

    expect(await verifyUserTotp(db, user.id, code, at(60))).toBe(true);
    expect(await verifyUserTotp(db, user.id, code, at(70))).toBe(false);
    expect(await verifyUserTotp(db, user.id, codeAt(secret, NOW), at(10))).toBe(
      false,
    );
  });

  it("refuses a Nutzer without TOTP", async () => {
    const db = await freshDb();
    const user = await anna(db);
    expect(await verifyUserTotp(db, user.id, "123456", NOW)).toBe(false);
  });

  it("refuses anything that is no six-digit code", async () => {
    const db = await freshDb();
    const { user } = await enrolledAnna(db);
    for (const bad of [
      "12345",
      "1234567",
      "abcdef",
      123456 as unknown as string,
    ]) {
      expect(await verifyUserTotp(db, user.id, bad, NOW)).toBe(false);
    }
  });
});
