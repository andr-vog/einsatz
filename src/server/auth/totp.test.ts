import { randomUUID } from "node:crypto";
import { generateSync } from "otplib";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import { enrollPasskey } from "@/test/passkey";
import { enableTotp } from "@/test/totp";
import {
  CHALLENGE_TTL_MS,
  createChallenge,
  findConfirmedEnrollment,
} from "./login-challenges";
import { listPasskeys } from "./passkeys";
import { countRecoveryCodes } from "./recovery-codes";
import { insertSession } from "./sessions";
import {
  confirmTotpEnrollment,
  disableTotp,
  hasTotp,
  pendingTotpEnrollment,
  regenerateRecoveryCodes,
  resetTwoFactor,
  SESSION_ENROLLMENT_TTL_MS,
  totpIssuer,
  totpStatus,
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
  const { secret } = await enableTotp(db, user.id, NOW);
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
  const atLogin = async (db: Db, userId: string, when = NOW) => ({
    challenge: await createChallenge(db, userId, "einrichtung", when),
  });
  async function onTheKontoPage(db: Db, userId: string) {
    const session = randomUUID();
    await insertSession(db, {
      token: session,
      userId,
      expiresAt: new Date(NOW.getTime() + 86_400_000),
    });
    return { session };
  }

  it("offers a secret and an otpauth URI with issuer and Nutzername, stored only encrypted with its Vor-Anmeldung", async () => {
    vi.stubEnv("TOTP_ISSUER", "");
    const db = await freshDb();
    const user = await anna(db);
    const owner = await atLogin(db, user.id);

    const { secret, uri } = await pendingTotpEnrollment(db, owner, NOW);

    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(uri).toMatch(/^otpauth:\/\/totp\/Einsatz%20\(DRK\):anna\?/);
    expect(uri).toContain(`secret=${secret}`);
    const { rows } = await db.query<{ totp_pending_secret: string }>(
      "SELECT totp_pending_secret FROM login_challenges",
    );
    expect(rows[0].totp_pending_secret).toMatch(/^v2:/);
    expect(rows[0].totp_pending_secret).not.toContain(secret);
    expect(await hasTotp(db, user.id)).toBe(false);
  });

  it("keeps offering the same secret to its owner, and a new one to every other", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const login = await atLogin(db, user.id);
    const konto = await onTheKontoPage(db, user.id);

    const first = await pendingTotpEnrollment(db, login, NOW);
    expect(await pendingTotpEnrollment(db, login, NOW)).toEqual(first);
    const other = await pendingTotpEnrollment(
      db,
      await atLogin(db, user.id),
      NOW,
    );
    const onKonto = await pendingTotpEnrollment(db, konto, NOW);
    expect(new Set([first.secret, other.secret, onKonto.secret]).size).toBe(3);
    expect(await pendingTotpEnrollment(db, konto, NOW)).toEqual(onKonto);
  });

  it("offers a secret from the given source instead of a random one, but keeps an already offered one", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const login = await atLogin(db, user.id);
    const fixed = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

    const { secret } = await pendingTotpEnrollment(db, login, NOW, () => fixed);
    expect(secret).toBe(fixed);
    expect(
      (await pendingTotpEnrollment(db, login, NOW, () => "ANDERES")).secret,
    ).toBe(fixed);
    expect(
      await confirmTotpEnrollment(db, login, codeAt(fixed, NOW), NOW),
    ).toMatchObject({ status: "ok" });
  });

  it("forgets the secret begun on the Konto page after 15 minutes", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const konto = await onTheKontoPage(db, user.id);
    const { secret } = await pendingTotpEnrollment(db, konto, NOW);
    expect(SESSION_ENROLLMENT_TTL_MS).toBe(15 * 60_000);
    const later = new Date(NOW.getTime() + SESSION_ENROLLMENT_TTL_MS);

    expect(
      await confirmTotpEnrollment(db, konto, codeAt(secret, later), later),
    ).toEqual({ status: "expired" });
    expect((await pendingTotpEnrollment(db, konto, later)).secret).not.toBe(
      secret,
    );
  });

  it("refuses to begin for an expired Vor-Anmeldung or an unknown session", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const login = await atLogin(db, user.id);
    const later = new Date(NOW.getTime() + CHALLENGE_TTL_MS.einrichtung);
    const expired =
      "Die Einrichtung ist abgelaufen. Bitte die Seite neu laden und neu beginnen.";
    await expect(pendingTotpEnrollment(db, login, later)).rejects.toThrow(
      expired,
    );
    await expect(
      pendingTotpEnrollment(db, { session: "keine" }, NOW),
    ).rejects.toThrow(expired);
  });

  it("turns TOTP on once a code confirms it, hands out the recovery codes and records it", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const konto = await onTheKontoPage(db, user.id);
    const { secret } = await pendingTotpEnrollment(db, konto, NOW);

    const result = await confirmTotpEnrollment(
      db,
      konto,
      codeAt(secret, NOW),
      NOW,
    );

    expect(result).toMatchObject({ status: "ok" });
    expect(result.status === "ok" && result.recoveryCodes).toHaveLength(10);
    expect(await hasTotp(db, user.id)).toBe(true);
    expect(await countRecoveryCodes(db, user.id)).toBe(10);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "2fa-eingerichtet",
      actor: "anna",
      text: "Zwei-Faktor-Anmeldung (TOTP) für „anna“ eingerichtet",
    });
    const { rows } = await db.query(
      "SELECT 1 FROM sessions WHERE totp_pending_secret IS NOT NULL",
    );
    expect(rows).toEqual([]);
  });

  it("marks the Vor-Anmeldung that set TOTP up, and only that one", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const login = await atLogin(db, user.id);
    const bystander = await atLogin(db, user.id);
    const { secret } = await pendingTotpEnrollment(db, login, NOW);
    await confirmTotpEnrollment(db, login, codeAt(secret, NOW), NOW);

    expect(await findConfirmedEnrollment(db, login.challenge, NOW)).toEqual({
      userId: user.id,
      username: "anna",
      role: "fuehrung",
    });
    expect(
      await findConfirmedEnrollment(db, bystander.challenge, NOW),
    ).toBeNull();
  });

  it("keeps TOTP off after a wrong code, and without a begun enrollment", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const konto = await onTheKontoPage(db, user.id);
    expect(await confirmTotpEnrollment(db, konto, "123456", NOW)).toEqual({
      status: "expired",
    });
    await pendingTotpEnrollment(db, konto, NOW);
    expect(await confirmTotpEnrollment(db, konto, "000000", NOW)).toEqual({
      status: "invalid",
    });
    expect(await hasTotp(db, user.id)).toBe(false);
  });

  it("counts every attempt at a Vor-Anmeldung, and ends it after the fifth", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const login = await atLogin(db, user.id);
    const { secret } = await pendingTotpEnrollment(db, login, NOW);
    for (let i = 0; i < 4; i++) {
      expect(await confirmTotpEnrollment(db, login, "000000", NOW)).toEqual({
        status: "invalid",
      });
    }
    expect(await confirmTotpEnrollment(db, login, "000000", NOW)).toEqual({
      status: "expired",
    });
    expect(
      await confirmTotpEnrollment(db, login, codeAt(secret, NOW), NOW),
    ).toEqual({ status: "expired" });
  });

  it("never replaces a TOTP already set up, nor confirms while the account is locked", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const login = await atLogin(db, user.id);
    const konto = await onTheKontoPage(db, user.id);
    const fromLogin = await pendingTotpEnrollment(db, login, NOW);
    const fromKonto = await pendingTotpEnrollment(db, konto, NOW);
    await confirmTotpEnrollment(db, konto, codeAt(fromKonto.secret, NOW), NOW);

    expect(
      await confirmTotpEnrollment(
        db,
        login,
        codeAt(fromLogin.secret, NOW),
        NOW,
      ),
    ).toEqual({ status: "expired" });

    const carla = await insertUser(db, {
      username: "carla",
      passwordHash: "x",
      role: "fuehrung",
    });
    const locked = await atLogin(db, carla.id);
    const { secret } = await pendingTotpEnrollment(db, locked, NOW);
    await db.query(
      "INSERT INTO login_locks (username_lower, locked_until) VALUES ('carla', $1)",
      [new Date(NOW.getTime() + 60_000).toISOString()],
    );
    expect(
      await confirmTotpEnrollment(db, locked, codeAt(secret, NOW), NOW),
    ).toEqual({ status: "locked" });
    expect(await hasTotp(db, carla.id)).toBe(false);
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

describe("the encrypted TOTP secret", () => {
  it("is bound to its Nutzer: copied to another account, it opens nothing", async () => {
    const db = await freshDb();
    const { secret } = await enrolledAnna(db);
    const bert = await insertUser(db, {
      username: "bert",
      passwordHash: "x",
      role: "fuehrung",
    });
    await db.query(
      `UPDATE users SET totp_secret = (SELECT totp_secret FROM users WHERE username = 'anna')
        WHERE id = $1`,
      [bert.id],
    );
    await expect(
      verifyUserTotp(db, bert.id, codeAt(secret, at(60)), at(60)),
    ).rejects.toThrow();
  });
});

describe("totpStatus", () => {
  it("says whether TOTP is on, since when, and how many recovery codes are left", async () => {
    const db = await freshDb();
    const user = await anna(db);
    expect(await totpStatus(db, user.id)).toEqual({
      enabled: false,
      enabledAt: null,
      recoveryCodesLeft: 0,
    });
    await enableTotp(db, user.id, NOW);
    expect(await totpStatus(db, user.id)).toEqual({
      enabled: true,
      enabledAt: NOW,
      recoveryCodesLeft: 10,
    });
  });
});

describe("regenerateRecoveryCodes", () => {
  it("replaces the codes with a valid TOTP code and records it", async () => {
    const db = await freshDb();
    const { user, secret } = await enrolledAnna(db);

    const codes = await regenerateRecoveryCodes(
      db,
      user.id,
      codeAt(secret, at(60)),
      at(60),
    );

    expect(codes).toHaveLength(10);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "wiederherstellungscodes-erzeugt",
      actor: "anna",
      text: "Neue Wiederherstellungscodes für „anna“ erzeugt",
    });
  });

  it("changes nothing without a valid code", async () => {
    const db = await freshDb();
    const { user } = await enrolledAnna(db);
    expect(
      await regenerateRecoveryCodes(db, user.id, "000000", at(60)),
    ).toBeNull();
    expect(await countRecoveryCodes(db, user.id)).toBe(10);
  });
});

describe("disableTotp", () => {
  async function enrolledMitarbeit(db: Db) {
    const user = await insertUser(db, {
      username: "carla",
      passwordHash: "x",
      role: "mitarbeit",
    });
    const { secret } = await enableTotp(db, user.id, NOW);
    return { user, secret };
  }

  it("turns TOTP off for Mitarbeit without the requirement, with a valid code, and records it", async () => {
    const db = await freshDb();
    const { user, secret } = await enrolledMitarbeit(db);

    expect(await disableTotp(db, user.id, codeAt(secret, at(60)), at(60))).toBe(
      true,
    );

    expect(await totpStatus(db, user.id)).toEqual({
      enabled: false,
      enabledAt: null,
      recoveryCodesLeft: 0,
    });
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "2fa-abgeschaltet",
      actor: "carla",
      text: "Zwei-Faktor-Anmeldung (TOTP) für „carla“ abgeschaltet",
    });
  });

  it("keeps TOTP on with a wrong code", async () => {
    const db = await freshDb();
    const { user } = await enrolledMitarbeit(db);
    expect(await disableTotp(db, user.id, "000000", at(60))).toBe(false);
    expect(await hasTotp(db, user.id)).toBe(true);
  });

  it("refuses where the second factor is required", async () => {
    const db = await freshDb();
    const { user, secret } = await enrolledAnna(db);
    const required = new ValidationError(
      "Für dieses Konto ist die Zwei-Faktor-Anmeldung Pflicht; abschalten kann sie nur ein Admin per Zurücksetzen.",
    );
    await expect(
      disableTotp(db, user.id, codeAt(secret, at(60)), at(60)),
    ).rejects.toThrow(required);

    const mitarbeit = await enrolledMitarbeit(db);
    await db.query("UPDATE app_settings SET two_factor_for_all = true");
    await expect(
      disableTotp(
        db,
        mitarbeit.user.id,
        codeAt(mitarbeit.secret, at(60)),
        at(60),
      ),
    ).rejects.toThrow(required);
  });
});

describe("resetTwoFactor", () => {
  const CHEF = { id: "00000000-0000-0000-0000-00000000c4ef", username: "chef" };

  it("clears TOTP and the recovery codes, ends all sessions and records it", async () => {
    const db = await freshDb();
    const { user } = await enrolledAnna(db);
    await db.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at)
       VALUES ('h', $1, now() + interval '1 hour')`,
      [user.id],
    );

    await resetTwoFactor(db, user.id, CHEF);

    expect(await totpStatus(db, user.id)).toEqual({
      enabled: false,
      enabledAt: null,
      recoveryCodesLeft: 0,
    });
    expect((await db.query("SELECT 1 FROM sessions")).rows).toEqual([]);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "2fa-zurückgesetzt",
      actor: "chef",
      text: "Zwei-Faktor-Anmeldung von „anna“ zurückgesetzt",
    });
  });

  it("removes the account's passkeys as well", async () => {
    const db = await freshDb();
    const { user } = await enrolledAnna(db);
    await enrollPasskey(db, { id: user.id, username: "anna" });

    await resetTwoFactor(db, user.id, CHEF);

    expect(await listPasskeys(db, user.id)).toEqual([]);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      text: "Zwei-Faktor-Anmeldung von „anna“ zurückgesetzt, 1 Passkey entfernt",
    });
  });

  it("refuses the admin's own, an account without TOTP, an unknown one and a malformed ID", async () => {
    const db = await freshDb();
    const { user } = await enrolledAnna(db);
    await expect(
      resetTwoFactor(db, user.id, { id: user.id, username: "anna" }),
    ).rejects.toThrow(
      "Die eigene Zwei-Faktor-Anmeldung lässt sich nicht zurücksetzen.",
    );
    await resetTwoFactor(db, user.id, CHEF);
    await expect(resetTwoFactor(db, user.id, CHEF)).rejects.toThrow(
      "Für dieses Konto ist keine Zwei-Faktor-Anmeldung eingerichtet.",
    );
    await expect(
      resetTwoFactor(db, "00000000-0000-0000-0000-000000000099", CHEF),
    ).rejects.toThrow("Nutzer nicht gefunden.");
    await expect(resetTwoFactor(db, "kein-uuid", CHEF)).rejects.toThrow(
      "Ungültige ID.",
    );
  });
});
