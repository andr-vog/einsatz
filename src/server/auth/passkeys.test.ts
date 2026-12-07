import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import { SoftAuthenticator } from "@/test/soft-authenticator";
import {
  addPasskey,
  attemptPasskeyLogin,
  deletePasskey,
  listPasskeys,
  listPasskeysByUser,
  MAX_OPEN_LOGIN_CHALLENGES,
  MAX_PASSKEYS_PER_USER,
  PASSKEY_NOT_ADDED,
  passkeyLoginOptions,
  passkeyRegistrationOptions,
  removeAllPasskeys,
} from "./passkeys";
import { hashPassword } from "./password";
import { LoginRateLimiter } from "./rate-limit";
import { insertUser, setUserActive } from "./users";
import type { WebAuthnConfig } from "./webauthn-config";

const CONFIG: WebAuthnConfig = {
  rpId: "localhost",
  rpName: "Einsatz (Test)",
  origins: ["http://localhost:3000"],
};
const IP = "192.0.2.7";

async function seedAnna(db: Db) {
  return insertUser(db, {
    username: "anna",
    passwordHash: await hashPassword("a-good-password"),
    role: "fuehrung",
  });
}

/** Registriert einen Passkey in Software für `user`. */
async function registered(
  db: Db,
  user: { id: string; username: string },
  name = "iPhone",
) {
  const device = new SoftAuthenticator();
  const options = await passkeyRegistrationOptions(db, user, CONFIG);
  const passkey = await addPasskey(
    db,
    user,
    name,
    device.register(options),
    CONFIG,
  );
  return { device, passkey };
}

const generous = () => new LoginRateLimiter(1000, 1000);

async function logIn(db: Db, device: SoftAuthenticator, limiter = generous()) {
  const options = await passkeyLoginOptions(db, CONFIG);
  return attemptPasskeyLogin(
    db,
    limiter,
    IP,
    device.authenticate(options),
    CONFIG,
  );
}

const NOT_ADDED = new ValidationError(PASSKEY_NOT_ADDED);

describe("adding a passkey", () => {
  it("stores nothing when the guard refuses inside the transaction", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const device = new SoftAuthenticator();
    const options = await passkeyRegistrationOptions(db, anna, CONFIG);
    let ranInTransaction = false;

    await expect(
      addPasskey(
        db,
        anna,
        "iPhone",
        device.register(options),
        CONFIG,
        async (tx) => {
          ranInTransaction = tx !== db;
          throw new ValidationError("Nicht mehr.");
        },
      ),
    ).rejects.toThrow(new ValidationError("Nicht mehr."));

    expect(ranInTransaction).toBe(true);
    expect(await listPasskeys(db, anna.id)).toEqual([]);
  });

  it("stores it under its name and lists it", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const { passkey } = await registered(db, anna, "  iPhone Anna ");

    expect(await listPasskeys(db, anna.id)).toEqual([
      {
        id: passkey.id,
        name: "iPhone Anna",
        createdAt: expect.any(Date),
        lastUsedAt: null,
      },
    ]);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "nutzer-passkey-hinzugefügt",
      actor: "anna",
      text: "Passkey „iPhone Anna“ für „anna“ hinzugefügt",
    });
  });

  it("asks the device to verify the user and keep the passkey on it", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const options = await passkeyRegistrationOptions(db, anna, CONFIG);
    expect(options).toMatchObject({
      rp: { id: "localhost", name: "Einsatz (Test)" },
      user: { name: "anna" },
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "required",
      },
    });
  });

  it("offers only ES256 and RS256, not Ed25519", async () => {
    // Proton Pass legt Ed25519-Passkeys an, kann mit ihnen aber nicht
    // anmelden (AuthenticatorError 38). ES256 können alle Geräte.
    const db = await freshDb();
    const anna = await seedAnna(db);
    const options = await passkeyRegistrationOptions(db, anna, CONFIG);
    expect(options.pubKeyCredParams).toEqual([
      { alg: -7, type: "public-key" },
      { alg: -257, type: "public-key" },
    ]);
  });

  it("asks the device not to register a second passkey it already holds", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const { device } = await registered(db, anna);
    const options = await passkeyRegistrationOptions(db, anna, CONFIG);
    expect(options.excludeCredentials?.map((c) => c.id)).toEqual([
      device.credentialId,
    ]);
  });

  it("needs a name", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const options = await passkeyRegistrationOptions(db, anna, CONFIG);
    const response = new SoftAuthenticator().register(options);
    await expect(addPasskey(db, anna, "  ", response, CONFIG)).rejects.toThrow(
      new ValidationError("Bitte eine Bezeichnung angeben."),
    );
  });

  it("accepts each registration only once", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const options = await passkeyRegistrationOptions(db, anna, CONFIG);
    const response = new SoftAuthenticator().register(options);
    await addPasskey(db, anna, "iPhone", response, CONFIG);
    await expect(
      addPasskey(db, anna, "iPhone", response, CONFIG),
    ).rejects.toThrow(NOT_ADDED);
    expect(await listPasskeys(db, anna.id)).toHaveLength(1);
  });

  it("refuses a registration started for another account", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const bernd = await insertUser(db, {
      username: "bernd",
      passwordHash: await hashPassword("another-password"),
      role: "mitarbeit",
    });
    const options = await passkeyRegistrationOptions(db, anna, CONFIG);
    const response = new SoftAuthenticator().register(options);
    await expect(
      addPasskey(db, bernd, "iPhone", response, CONFIG),
    ).rejects.toThrow(NOT_ADDED);
  });

  it("refuses a registration made for another site", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const options = await passkeyRegistrationOptions(db, anna, CONFIG);
    const device = new SoftAuthenticator();
    await expect(
      addPasskey(
        db,
        anna,
        "iPhone",
        device.register(options, { origin: "https://evil.example" }),
        CONFIG,
      ),
    ).rejects.toThrow(NOT_ADDED);
  });

  it("refuses a device that did not verify the user", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const options = await passkeyRegistrationOptions(db, anna, CONFIG);
    const device = new SoftAuthenticator(undefined, { userVerified: false });
    await expect(
      addPasskey(db, anna, "Stick", device.register(options), CONFIG),
    ).rejects.toThrow(NOT_ADDED);
  });

  it("refuses garbage instead of a registration", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    await passkeyRegistrationOptions(db, anna, CONFIG);
    for (const response of [null, "x", { id: 1 }, { response: {} }]) {
      await expect(
        addPasskey(db, anna, "iPhone", response, CONFIG),
      ).rejects.toThrow(NOT_ADDED);
    }
  });

  it(`stops at ${MAX_PASSKEYS_PER_USER} passkeys per account`, async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    for (let i = 0; i < MAX_PASSKEYS_PER_USER; i++) {
      await registered(db, anna, `Gerät ${i}`);
    }
    await expect(registered(db, anna)).rejects.toThrow(
      new ValidationError("Mehr als 20 Passkeys je Konto gehen nicht."),
    );
  });
});

describe("deleting a passkey", () => {
  it("removes it, so the device no longer logs in", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const { device, passkey } = await registered(db, anna);

    await deletePasskey(db, anna, passkey.id);

    expect(await listPasskeys(db, anna.id)).toEqual([]);
    expect(await logIn(db, device)).toEqual({ status: "invalid" });
    expect((await listSystemLogEntries(db)).map((e) => e.text)).toContain(
      "Passkey „iPhone“ von „anna“ entfernt",
    );
  });

  it("refuses to delete another account's passkey", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const bernd = await insertUser(db, {
      username: "bernd",
      passwordHash: await hashPassword("another-password"),
      role: "mitarbeit",
    });
    const { passkey } = await registered(db, anna);
    await expect(deletePasskey(db, bernd, passkey.id)).rejects.toThrow(
      new ValidationError("Passkey nicht gefunden."),
    );
    expect(await listPasskeys(db, anna.id)).toHaveLength(1);
  });

  it("is logged with the admin who removed it", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const { passkey } = await registered(db, anna);

    await deletePasskey(db, anna, passkey.id, "chef");

    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "nutzer-passkey-entfernt",
      actor: "chef",
      text: "Passkey „iPhone“ von „anna“ entfernt",
    });
  });
});

describe("removing all passkeys of an account", () => {
  it("removes only that account's passkeys and counts them", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const bernd = await insertUser(db, {
      username: "bernd",
      passwordHash: await hashPassword("another-password"),
      role: "mitarbeit",
    });
    const { device } = await registered(db, anna, "iPhone");
    await registered(db, anna, "Laptop");
    await registered(db, bernd);

    expect(await removeAllPasskeys(db, anna.id)).toBe(2);

    expect(await listPasskeys(db, anna.id)).toEqual([]);
    expect(await listPasskeys(db, bernd.id)).toHaveLength(1);
    expect(await logIn(db, device)).toEqual({ status: "invalid" });
    expect(await removeAllPasskeys(db, anna.id)).toBe(0);
  });
});

describe("listing the passkeys of all accounts", () => {
  it("groups them by account, oldest first", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    await registered(db, anna, "iPhone");
    await registered(db, anna, "Laptop");

    const byUser = await listPasskeysByUser(db);

    expect(byUser.get(anna.id)?.map((p) => p.name)).toEqual([
      "iPhone",
      "Laptop",
    ]);
    expect(byUser.size).toBe(1);
  });
});

describe("logging in with a passkey", () => {
  it("logs in the passkey's account and notes when it was used", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const { device } = await registered(db, anna);

    expect(await logIn(db, device)).toMatchObject({
      status: "ok",
      user: { id: anna.id, username: "anna" },
    });
    expect((await listPasskeys(db, anna.id))[0].lastUsedAt).toBeInstanceOf(
      Date,
    );
  });

  it("asks the device to verify the user, without naming an account", async () => {
    const db = await freshDb();
    const options = await passkeyLoginOptions(db, CONFIG);
    expect(options).toMatchObject({
      rpId: "localhost",
      userVerification: "required",
    });
    expect(options.allowCredentials ?? []).toEqual([]);
  });

  it("pushes out the oldest open login challenge instead of refusing a new one", async () => {
    const db = await freshDb();
    await db.query(
      `INSERT INTO webauthn_challenges (challenge, purpose, expires_at)
       SELECT 'c' || i, 'anmeldung', now() + make_interval(secs => 60 + i)
         FROM generate_series(1, $1) AS i`,
      [MAX_OPEN_LOGIN_CHALLENGES],
    );
    const options = await passkeyLoginOptions(db, CONFIG);
    expect(options.challenge).toBeTruthy();
    const { rows } = await db.query<{ open: number; oldest: boolean }>(
      `SELECT count(*)::int AS open,
              bool_or(challenge = 'c1') AS oldest,
              bool_or(challenge = $1) AS newest
         FROM webauthn_challenges WHERE purpose = 'anmeldung'`,
      [options.challenge],
    );
    expect(rows[0]).toEqual({
      open: MAX_OPEN_LOGIN_CHALLENGES,
      oldest: false,
      newest: true,
    });
  });

  it("accepts each answer only once", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const { device } = await registered(db, anna);
    const options = await passkeyLoginOptions(db, CONFIG);
    const answer = device.authenticate(options);
    const limiter = generous();
    await attemptPasskeyLogin(db, limiter, IP, answer, CONFIG);
    expect(await attemptPasskeyLogin(db, limiter, IP, answer, CONFIG)).toEqual({
      status: "invalid",
    });
  });

  it("does not take a registration's challenge for a login", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const { device } = await registered(db, anna);
    const options = await passkeyRegistrationOptions(db, anna, CONFIG);
    const answer = device.authenticate({
      challenge: options.challenge,
      rpId: "localhost",
    });
    expect(
      await attemptPasskeyLogin(db, generous(), IP, answer, CONFIG),
    ).toEqual({ status: "invalid" });
  });

  it("refuses a challenge that has expired", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const { device } = await registered(db, anna);
    const options = await passkeyLoginOptions(db, CONFIG);
    await db.query(
      "UPDATE webauthn_challenges SET expires_at = now() - interval '1 second'",
    );
    expect(
      await attemptPasskeyLogin(
        db,
        generous(),
        IP,
        device.authenticate(options),
        CONFIG,
      ),
    ).toEqual({ status: "invalid" });
  });

  it("refuses an answer for another site", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const { device } = await registered(db, anna);
    const options = await passkeyLoginOptions(db, CONFIG);
    expect(
      await attemptPasskeyLogin(
        db,
        generous(),
        IP,
        device.authenticate(options, { origin: "https://evil.example" }),
        CONFIG,
      ),
    ).toEqual({ status: "invalid" });
  });

  it("refuses a cloned device whose counter went backwards", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const { device } = await registered(db, anna);
    await logIn(db, device);
    await logIn(db, device);
    const options = await passkeyLoginOptions(db, CONFIG);
    expect(
      await attemptPasskeyLogin(
        db,
        generous(),
        IP,
        device.authenticate(options, { counter: 1 }),
        CONFIG,
      ),
    ).toEqual({ status: "invalid" });
  });

  it("refuses a deactivated account and notes why in the system log", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const { device } = await registered(db, anna);
    await setUserActive(db, anna.id, false);

    expect(await logIn(db, device)).toEqual({ status: "invalid" });
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "anmeldung-fehlgeschlagen",
      actor: "anna",
      text: "Anmeldung von „anna“ mit Passkey fehlgeschlagen (Konto deaktiviert)",
      ip: "192.0.2.0",
    });
  });

  it("notes an unknown passkey in the system log without an account", async () => {
    const db = await freshDb();
    expect(await logIn(db, new SoftAuthenticator())).toEqual({
      status: "invalid",
    });
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "anmeldung-fehlgeschlagen",
      actor: null,
      text: "Anmeldung mit unbekanntem Passkey fehlgeschlagen",
    });
  });

  it("refuses garbage instead of an answer", async () => {
    const db = await freshDb();
    for (const response of [null, 42, { id: "x".repeat(5000) }, {}]) {
      expect(
        await attemptPasskeyLogin(db, generous(), IP, response, CONFIG),
      ).toEqual({ status: "invalid" });
    }
  });

  it("counts failures against the login limit", async () => {
    const db = await freshDb();
    const limiter = new LoginRateLimiter(1000, 2);
    const stranger = new SoftAuthenticator();
    await logIn(db, stranger, limiter);
    await logIn(db, stranger, limiter);
    expect(await logIn(db, stranger, limiter)).toEqual({
      status: "rate-limited",
    });
  });
});
