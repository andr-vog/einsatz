import { generateSync } from "otplib";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OutgoingMail } from "@/server/archive/archive-mail";
import type { Db } from "@/server/db/db";
import { forgetServiceKeys } from "@/server/settings/service-keys";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { freshDb } from "@/test/db";
import { TEST_WEBAUTHN } from "@/test/passkey";
import { insertHelferUser } from "@/test/sign-in";
import { SoftAuthenticator } from "@/test/soft-authenticator";
import { enableTotp } from "@/test/totp";
import { lockedUntil, recordFailure } from "./account-lock";
import { authenticate } from "./login";
import {
  addPasskey,
  listPasskeys,
  passkeyLoginOptions,
  passkeyRegistrationOptions,
} from "./passkeys";
import { hashPassword } from "./password";
import {
  findResetLink,
  MAX_RESET_MAILS_PER_HOUR,
  notifyPasswordChanged,
  PASSWORD_RESET_TTL_MS,
  passwordChangedMailText,
  passwordResetAvailable,
  pruneResetLinks,
  RESET_LINK_INVALID,
  type ResetProof,
  redeemResetLink,
  requestPasswordReset,
  resetMailText,
  SECOND_FACTOR_NEEDED,
  WRONG_RESET_CODE,
  WRONG_RESET_PASSKEY,
} from "./password-reset";
import { LoginRateLimiter } from "./rate-limit";
import { findUserBySessionToken, insertSession } from "./sessions";
import { findUserByUsername, insertUser, type Role } from "./users";

const IP = "192.0.2.7";
const NEW_PASSWORD = "ein-ganz-neues-passwort";
const generous = () => new LoginRateLimiter(1000, 1000);

afterEach(() => {
  vi.unstubAllEnvs();
  forgetServiceKeys();
});

function configureSmtp() {
  vi.stubEnv("SMTP_HOST", "mail.example.org");
  vi.stubEnv("SMTP_PORT", "");
  vi.stubEnv("SMTP_USER", "");
  vi.stubEnv("SMTP_PASSWORD", "");
  vi.stubEnv("SMTP_FROM", "lage@example.org");
}

/** Ein Postfach für die Tests: merkt sich, was verschickt wurde. */
function mailbox() {
  const sent: OutgoingMail[] = [];
  return {
    sent,
    send: async (_config: unknown, mail: OutgoingMail) => {
      sent.push(mail);
    },
    /** Der Token aus dem Link der letzten Mail. */
    token: () => {
      const match = /\/passwort-neu\/([A-Za-z0-9_-]+)/.exec(
        sent.at(-1)?.text ?? "",
      );
      if (!match) throw new Error("Kein Link in der Mail.");
      return match[1];
    },
  };
}

async function account(
  db: Db,
  username: string,
  options: { role?: Role; email?: string | null } = {},
) {
  const user = await insertUser(db, {
    username,
    passwordHash: await hashPassword("das-alte-passwort"),
    role: options.role ?? "fuehrung",
  });
  await db.query("UPDATE users SET email = $2 WHERE id = $1", [
    user.id,
    options.email === undefined ? `${username}@example.org` : options.email,
  ]);
  return user;
}

/** Fordert für `input` einen Link an und liefert dessen Token. */
async function linkFor(db: Db, input: string) {
  const box = mailbox();
  await requestPasswordReset(db, input, IP, box.send);
  return box.token();
}

const logTexts = async (db: Db) =>
  (await listSystemLogEntries(db)).map((entry) => entry.text);

describe("passwordResetAvailable", () => {
  it("needs SMTP and a fixed address of the application", () => {
    expect(passwordResetAvailable()).toBe(false);
    configureSmtp();
    expect(passwordResetAvailable()).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("WEBAUTHN_RP_ID", "");
    expect(passwordResetAvailable()).toBe(false);
  });
});

describe("requestPasswordReset", () => {
  it("mails a link to the account found by username or address", async () => {
    configureSmtp();
    const db = await freshDb();
    const anna = await account(db, "anna");
    const box = mailbox();

    await requestPasswordReset(db, "  ANNA ", IP, box.send);
    await requestPasswordReset(db, "Anna@Example.org", IP, box.send);

    expect(box.sent).toHaveLength(2);
    expect(box.sent[0]).toMatchObject({
      to: ["anna@example.org"],
      subject: "Passwort zurücksetzen – Einsatz-Anwendung",
    });
    expect(box.sent[0].text).toContain("Dein Nutzername: anna");
    expect(box.sent[0].text).toContain("http://localhost:3000/passwort-neu/");
    expect(await findResetLink(db, box.token())).toMatchObject({
      userId: anna.id,
      username: "anna",
      totp: false,
      passkey: false,
    });
    expect(await logTexts(db)).toContain("Rücksetzlink für „anna“ verschickt");
  });

  it("mails each account sharing the address its own link", async () => {
    configureSmtp();
    const db = await freshDb();
    await account(db, "anna", { email: "familie@example.org" });
    await account(db, "bert", { email: "familie@example.org" });
    const box = mailbox();

    await requestPasswordReset(db, "familie@example.org", IP, box.send);

    expect(
      box.sent.map((mail) => mail.text.match(/Nutzername: (\w+)/)?.[1]),
    ).toEqual(["anna", "bert"]);
  });

  it("mails no one for unknown input, accounts without address, access or activity, and function accounts", async () => {
    configureSmtp();
    const db = await freshDb();
    await account(db, "ohne", { email: null });
    const off = await account(db, "aus");
    await db.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [
      off.id,
    ]);
    const device = await account(db, "anzeige", { role: "funktion" });
    const pending = await insertHelferUser(db, "neu", "x");
    await db.query(
      "UPDATE users SET email = 'neu@example.org', access_since = NULL WHERE id = $1",
      [pending.id],
    );
    const box = mailbox();

    for (const input of [
      "niemand",
      "ohne",
      "aus",
      device.username,
      "neu",
      "",
      42,
      "x".repeat(300),
    ]) {
      await requestPasswordReset(db, input, IP, box.send);
    }

    expect(box.sent).toEqual([]);
  });

  it("mails Helfer with access, greeting them by first name", async () => {
    configureSmtp();
    const db = await freshDb();
    const helfer = await insertHelferUser(db, "STMHannaHelfer", "x");
    await db.query(
      "UPDATE users SET email = 'hanna@example.org' WHERE id = $1",
      [helfer.id],
    );
    const box = mailbox();

    await requestPasswordReset(db, "hanna@example.org", IP, box.send);

    expect(box.sent[0].text).toMatch(/^Hallo Hanna,/);
  });

  it("does nothing without SMTP", async () => {
    const db = await freshDb();
    await account(db, "anna");
    const box = mailbox();
    await requestPasswordReset(db, "anna", IP, box.send);
    expect(box.sent).toEqual([]);
  });

  it(`sends at most ${MAX_RESET_MAILS_PER_HOUR} links an hour per account`, async () => {
    configureSmtp();
    const db = await freshDb();
    await account(db, "anna");
    const box = mailbox();

    for (let i = 0; i <= MAX_RESET_MAILS_PER_HOUR; i++) {
      await requestPasswordReset(db, "anna", IP, box.send);
    }

    expect(box.sent).toHaveLength(MAX_RESET_MAILS_PER_HOUR);
    expect(await logTexts(db)).toContain(
      "Rücksetzlink für „anna“ nicht verschickt: zu viele Anfragen",
    );
  });

  it("lets a new link replace an open one", async () => {
    configureSmtp();
    const db = await freshDb();
    await account(db, "anna");
    const first = await linkFor(db, "anna");
    const second = await linkFor(db, "anna");

    expect(await findResetLink(db, first)).toBeNull();
    expect(await findResetLink(db, second)).not.toBeNull();
  });

  it("leaves no valid link when sending fails", async () => {
    configureSmtp();
    const db = await freshDb();
    await account(db, "anna");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    await requestPasswordReset(db, "anna", IP, async () => {
      throw new Error("Server weg");
    });

    expect(error).toHaveBeenCalledOnce();
    const { rows } = await db.query("SELECT 1 FROM password_reset_links");
    expect(rows).toEqual([]);
    expect(await logTexts(db)).toContain(
      "Rücksetzlink für „anna“ nicht verschickt: Versand fehlgeschlagen",
    );
  });
});

describe("findResetLink", () => {
  it("knows no link once expired, used or the account deactivated", async () => {
    configureSmtp();
    const db = await freshDb();
    const anna = await account(db, "anna");
    const token = await linkFor(db, "anna");
    expect(await findResetLink(db, "erfunden")).toBeNull();
    expect(await findResetLink(db, 42)).toBeNull();

    await db.query(
      "UPDATE password_reset_links SET expires_at = now() - interval '1 second'",
    );
    expect(await findResetLink(db, token)).toBeNull();

    const fresh = await linkFor(db, "anna");
    await db.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [
      anna.id,
    ]);
    expect(await findResetLink(db, fresh)).toBeNull();
  });

  it(`lets a link live ${PASSWORD_RESET_TTL_MS / 60_000} minutes`, async () => {
    configureSmtp();
    const db = await freshDb();
    await account(db, "anna");
    await linkFor(db, "anna");
    const { rows } = await db.query<{ minutes: number }>(
      "SELECT round(extract(epoch FROM expires_at - created_at) / 60)::int AS minutes FROM password_reset_links",
    );
    expect(rows[0].minutes).toBe(60);
  });
});

describe("redeemResetLink", () => {
  const none: ResetProof = { kind: "none" };

  it("sets the password, ends sessions and spends the link", async () => {
    configureSmtp();
    const db = await freshDb();
    const anna = await account(db, "anna");
    await db.query(
      "UPDATE users SET password_change_required = true WHERE id = $1",
      [anna.id],
    );
    await insertSession(db, {
      token: "alte-sitzung",
      userId: anna.id,
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    const token = await linkFor(db, "anna");

    expect(
      await redeemResetLink(db, generous(), IP, token, NEW_PASSWORD, none),
    ).toEqual({ id: anna.id, username: "anna" });

    expect(await authenticate(db, "anna", NEW_PASSWORD)).not.toBeNull();
    expect((await findUserByUsername(db, "anna"))?.passwordChangeRequired).toBe(
      false,
    );
    expect(await findUserBySessionToken(db, "alte-sitzung")).toBeNull();
    expect(await findResetLink(db, token)).toBeNull();
    await expect(
      redeemResetLink(db, generous(), IP, token, NEW_PASSWORD, none),
    ).rejects.toThrow(RESET_LINK_INVALID);
    expect(await logTexts(db)).toContain(
      "Passwort von „anna“ per E-Mail-Link zurückgesetzt",
    );
  });

  it("lifts a lock of the account", async () => {
    configureSmtp();
    const db = await freshDb();
    await account(db, "anna");
    for (let i = 0; i < 10; i++) await recordFailure(db, "anna");
    expect(await lockedUntil(db, "anna")).not.toBeNull();
    const token = await linkFor(db, "anna");

    await redeemResetLink(db, generous(), IP, token, NEW_PASSWORD, none);

    expect(await lockedUntil(db, "anna")).toBeNull();
    expect(await logTexts(db)).toContain(
      "Passwort von „anna“ per E-Mail-Link zurückgesetzt, Sperre aufgehoben",
    );
  });

  it("keeps the link when the new password breaks the rules", async () => {
    configureSmtp();
    const db = await freshDb();
    await account(db, "anna");
    const token = await linkFor(db, "anna");

    await expect(
      redeemResetLink(db, generous(), IP, token, "kurz", none),
    ).rejects.toThrow();
    await expect(
      redeemResetLink(db, generous(), IP, token, 42, none),
    ).rejects.toThrow("Bitte ein Passwort eingeben.");

    expect(await findResetLink(db, token)).not.toBeNull();
  });

  it("refuses made-up links", async () => {
    const db = await freshDb();
    await expect(
      redeemResetLink(db, generous(), IP, "erfunden", NEW_PASSWORD, none),
    ).rejects.toThrow(RESET_LINK_INVALID);
  });

  describe("with TOTP", () => {
    async function withTotp(db: Db) {
      const anna = await account(db, "anna");
      const totp = await enableTotp(db, anna.id);
      const token = await linkFor(db, "anna");
      return { anna, token, ...totp };
    }

    it("asks for the second factor", async () => {
      configureSmtp();
      const db = await freshDb();
      const { token } = await withTotp(db);
      expect(await findResetLink(db, token)).toMatchObject({ totp: true });
      await expect(
        redeemResetLink(db, generous(), IP, token, NEW_PASSWORD, none),
      ).rejects.toThrow(SECOND_FACTOR_NEEDED);
      expect(await findResetLink(db, token)).not.toBeNull();
    });

    it("takes the current code", async () => {
      configureSmtp();
      const db = await freshDb();
      const { token, secret } = await withTotp(db);
      await redeemResetLink(db, generous(), IP, token, NEW_PASSWORD, {
        kind: "code",
        code: generateSync({ secret }),
      });
      expect(await authenticate(db, "anna", NEW_PASSWORD)).not.toBeNull();
    });

    it("takes a recovery code", async () => {
      configureSmtp();
      const db = await freshDb();
      const { token, recoveryCodes } = await withTotp(db);
      await redeemResetLink(db, generous(), IP, token, NEW_PASSWORD, {
        kind: "code",
        code: recoveryCodes[0],
      });
      expect(await authenticate(db, "anna", NEW_PASSWORD)).not.toBeNull();
      expect(await logTexts(db)).toContain(
        "Wiederherstellungscode von „anna“ beim Zurücksetzen des Passworts genutzt, noch 9 übrig",
      );
    });

    it("counts a wrong code against the lock and keeps the old password", async () => {
      configureSmtp();
      const db = await freshDb();
      const { token } = await withTotp(db);
      for (let i = 0; i < 10; i++) {
        await expect(
          redeemResetLink(db, generous(), IP, token, NEW_PASSWORD, {
            kind: "code",
            code: "000000",
          }),
        ).rejects.toThrow(WRONG_RESET_CODE);
      }
      expect(await lockedUntil(db, "anna")).not.toBeNull();
      expect(
        await authenticate(db, "anna", "das-alte-passwort"),
      ).not.toBeNull();
      expect(await logTexts(db)).toContain(
        "Zurücksetzen des Passworts von „anna“ fehlgeschlagen (zweiter Faktor)",
      );
    });
  });

  describe("with a passkey", () => {
    async function withPasskey(db: Db) {
      const anna = await account(db, "anna");
      const device = new SoftAuthenticator();
      await addPasskey(
        db,
        anna,
        "Handy",
        device.register(
          await passkeyRegistrationOptions(db, anna, TEST_WEBAUTHN),
        ),
        TEST_WEBAUTHN,
      );
      const token = await linkFor(db, "anna");
      return { anna, device, token };
    }

    it("takes the account's own passkey and keeps it", async () => {
      configureSmtp();
      const db = await freshDb();
      const { anna, device, token } = await withPasskey(db);
      expect(await findResetLink(db, token)).toMatchObject({ passkey: true });

      await redeemResetLink(
        db,
        generous(),
        IP,
        token,
        NEW_PASSWORD,
        {
          kind: "passkey",
          response: device.authenticate(
            await passkeyLoginOptions(db, TEST_WEBAUTHN),
          ),
        },
        TEST_WEBAUTHN,
      );

      expect(await authenticate(db, "anna", NEW_PASSWORD)).not.toBeNull();
      expect(await listPasskeys(db, anna.id)).toHaveLength(1);
    });

    it("refuses another account's passkey", async () => {
      configureSmtp();
      const db = await freshDb();
      const { token } = await withPasskey(db);
      const bert = await account(db, "bert", { email: null });
      const device = new SoftAuthenticator();
      await addPasskey(
        db,
        bert,
        "Handy",
        device.register(
          await passkeyRegistrationOptions(db, bert, TEST_WEBAUTHN),
        ),
        TEST_WEBAUTHN,
      );

      await expect(
        redeemResetLink(
          db,
          generous(),
          IP,
          token,
          NEW_PASSWORD,
          {
            kind: "passkey",
            response: device.authenticate(
              await passkeyLoginOptions(db, TEST_WEBAUTHN),
            ),
          },
          TEST_WEBAUTHN,
        ),
      ).rejects.toThrow(WRONG_RESET_PASSKEY);
      expect(await findResetLink(db, token)).not.toBeNull();
    });

    it("needs the passkey when the account has no TOTP", async () => {
      configureSmtp();
      const db = await freshDb();
      const { token } = await withPasskey(db);
      await expect(
        redeemResetLink(
          db,
          generous(),
          IP,
          token,
          NEW_PASSWORD,
          { kind: "code", code: "123456" },
          TEST_WEBAUTHN,
        ),
      ).rejects.toThrow(SECOND_FACTOR_NEEDED);
    });
  });
});

describe("notifyPasswordChanged", () => {
  it("tells the account's address", async () => {
    configureSmtp();
    const db = await freshDb();
    const anna = await account(db, "anna");
    const box = mailbox();
    await notifyPasswordChanged(
      db,
      anna.id,
      box.send,
      new Date("2026-12-08T09:30:00Z"),
    );
    expect(box.sent).toEqual([
      expect.objectContaining({
        to: ["anna@example.org"],
        subject: "Passwort geändert – Einsatz-Anwendung",
      }),
    ]);
    expect(box.sent[0].text).toContain("8. Dezember 2026 um 10:30 Uhr");
  });

  it("stays quiet without address or SMTP, and on a failed send", async () => {
    const db = await freshDb();
    const anna = await account(db, "anna");
    const nobody = await account(db, "nobody", { email: null });
    const box = mailbox();
    await notifyPasswordChanged(db, anna.id, box.send);
    configureSmtp();
    await notifyPasswordChanged(db, nobody.id, box.send);
    expect(box.sent).toEqual([]);

    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await notifyPasswordChanged(db, anna.id, async () => {
      throw new Error("Server weg");
    });
    expect(error).toHaveBeenCalledOnce();
  });
});

describe("pruneResetLinks", () => {
  it("deletes links older than a day", async () => {
    configureSmtp();
    const db = await freshDb();
    await account(db, "anna");
    await linkFor(db, "anna");
    await pruneResetLinks(db);
    expect(
      (await db.query("SELECT 1 FROM password_reset_links")).rows,
    ).toHaveLength(1);
    await db.query(
      "UPDATE password_reset_links SET created_at = now() - interval '25 hours'",
    );
    await pruneResetLinks(db);
    expect((await db.query("SELECT 1 FROM password_reset_links")).rows).toEqual(
      [],
    );
  });
});

describe("mail texts", () => {
  it("names the user and how long the link lasts", () => {
    expect(
      resetMailText({ firstName: null, username: "anna", url: "https://x/y" }),
    ).toBe(
      [
        "Hallo,",
        "",
        "für dein Konto in der Einsatz-Anwendung wurde ein neues Passwort angefordert. Über diesen Link setzt du es:",
        "",
        "https://x/y",
        "",
        "Dein Nutzername: anna",
        "Der Link gilt einmal und 60 Minuten lang.",
        "",
        "Wenn du das nicht warst, kannst du diese Nachricht ignorieren. Dein Passwort bleibt dann unverändert.",
      ].join("\n"),
    );
    expect(
      passwordChangedMailText({
        firstName: "Vico",
        username: "STMVicoVogelgesang",
        at: new Date("2026-07-01T10:00:00Z"),
      }),
    ).toContain(
      "„STMVicoVogelgesang“ in der Einsatz-Anwendung wurde am 1. Juli 2026 um 12:00 Uhr geändert.",
    );
  });
});
