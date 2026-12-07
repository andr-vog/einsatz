import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import { SoftAuthenticator } from "@/test/soft-authenticator";
import { createSession } from "./login";
import {
  completeSetupLink,
  createSetupLink,
  findSetupLink,
  openSetupLinks,
  recentlyUsedSetupLinks,
  revokeSetupLink,
  SETUP_LINK_INVALID,
  SETUP_LINK_TTL_MS,
  setupLinkRegistrationOptions,
} from "./passkey-setup-links";
import { listPasskeys, PASSKEY_NOT_ADDED } from "./passkeys";
import { hashPassword } from "./password";
import { findUserBySessionToken } from "./sessions";
import { insertUser, type Role, setUserActive } from "./users";
import type { WebAuthnConfig } from "./webauthn-config";

const CONFIG: WebAuthnConfig = {
  rpId: "localhost",
  rpName: "Einsatz (Test)",
  origins: ["http://localhost:3000"],
};
const INVALID = new ValidationError(SETUP_LINK_INVALID);

async function seed(db: Db, role: Role = "einsatzleiter_mobil") {
  return insertUser(db, {
    username: "el-nord",
    passwordHash: await hashPassword("niemand-kennt-es"),
    role,
  });
}

/** Richtet über den Link einen Passkey ein, wie es das Handy täte. */
async function setUp(db: Db, token: string, name = "Diensthandy") {
  const device = new SoftAuthenticator();
  const options = await setupLinkRegistrationOptions(db, token, CONFIG);
  const user = await completeSetupLink(
    db,
    token,
    name,
    device.register(options),
    CONFIG,
  );
  return { device, user };
}

describe("creating a setup link", () => {
  it("is valid for 4 hours and noted in the system log", async () => {
    const db = await freshDb();
    const el = await seed(db);
    const now = new Date();
    const { token, expiresAt } = await createSetupLink(db, el.id, "chef", now);

    expect(SETUP_LINK_TTL_MS).toBe(4 * 60 * 60_000);
    expect(expiresAt.getTime() - now.getTime()).toBe(SETUP_LINK_TTL_MS);
    expect(await findSetupLink(db, token)).toEqual({
      userId: el.id,
      username: "el-nord",
      expiresAt,
    });
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "nutzer-einrichtungslink-erzeugt",
      actor: "chef",
      text: "Einrichtungslink für „el-nord“ erzeugt, gültig 4 Stunden",
    });
  });

  it("sets up a Funktionskonto too, the display itself opening the link", async () => {
    const db = await freshDb();
    const tv = await seed(db, "funktion");
    const { token } = await createSetupLink(db, tv.id, "chef");

    const { user } = await setUp(db, token, "Fernseher ELW");

    expect(user).toEqual({ id: tv.id, username: "el-nord" });
  });

  it("stores only a hash of the token", async () => {
    const db = await freshDb();
    const el = await seed(db);
    const { token } = await createSetupLink(db, el.id, "chef");
    const { rows } = await db.query<{ token_hash: string }>(
      "SELECT token_hash FROM passkey_setup_links",
    );
    expect(rows[0].token_hash).not.toContain(token);
  });

  it("replaces a link not used yet", async () => {
    const db = await freshDb();
    const el = await seed(db);
    const first = await createSetupLink(db, el.id, "chef");
    const second = await createSetupLink(db, el.id, "chef");
    expect(await findSetupLink(db, first.token)).toBeNull();
    expect(await findSetupLink(db, second.token)).not.toBeNull();
  });

  it("removes the passkeys and ends the sessions of the account, so a link someone else used first stops working", async () => {
    const db = await freshDb();
    const el = await seed(db);
    const first = await createSetupLink(db, el.id, "chef");
    await setUp(db, first.token, "Fremdes Handy");
    const session = await createSession(db, el.id);

    await createSetupLink(db, el.id, "chef");

    expect(await listPasskeys(db, el.id)).toEqual([]);
    expect(await findUserBySessionToken(db, session.token)).toBeNull();
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "nutzer-einrichtungslink-erzeugt",
      text: "Einrichtungslink für „el-nord“ erzeugt, gültig 4 Stunden, 1 Passkey entfernt",
    });
  });

  it("exists only for Einsatzleiter mobil and Funktionskonten", async () => {
    const db = await freshDb();
    const anna = await seed(db, "fuehrung");
    await expect(createSetupLink(db, anna.id, "chef")).rejects.toThrow(
      /nur für Funktionskonten und die Rolle Einsatzleiter mobil/,
    );
  });

  it("is refused for a deactivated account", async () => {
    const db = await freshDb();
    const el = await seed(db);
    await setUserActive(db, el.id, false);
    await expect(createSetupLink(db, el.id, "chef")).rejects.toThrow(
      new ValidationError("Das Konto ist deaktiviert."),
    );
  });
});

describe("using a setup link", () => {
  it("adds the passkey, which then logs in, and the link is spent", async () => {
    const db = await freshDb();
    const el = await seed(db);
    const { token } = await createSetupLink(db, el.id, "chef");

    const { user } = await setUp(db, token);

    expect(user).toEqual({ id: el.id, username: "el-nord" });
    expect(await listPasskeys(db, el.id)).toMatchObject([
      { name: "Diensthandy" },
    ]);
    expect(await findSetupLink(db, token)).toBeNull();
    await expect(setUp(db, token)).rejects.toThrow(INVALID);
  });

  it("stays open when the passkey fails, so a second try works", async () => {
    const db = await freshDb();
    const el = await seed(db);
    const { token } = await createSetupLink(db, el.id, "chef");
    await setupLinkRegistrationOptions(db, token, CONFIG);

    await expect(
      completeSetupLink(db, token, "Diensthandy", { id: "x" }, CONFIG),
    ).rejects.toThrow(new ValidationError(PASSKEY_NOT_ADDED));

    expect(await findSetupLink(db, token)).not.toBeNull();
    await setUp(db, token);
    expect(await listPasskeys(db, el.id)).toHaveLength(1);
  });

  it("does not work after 4 hours", async () => {
    const db = await freshDb();
    const el = await seed(db);
    const { token } = await createSetupLink(
      db,
      el.id,
      "chef",
      new Date(Date.now() - SETUP_LINK_TTL_MS - 1000),
    );
    expect(await findSetupLink(db, token)).toBeNull();
    await expect(
      setupLinkRegistrationOptions(db, token, CONFIG),
    ).rejects.toThrow(INVALID);
  });

  it("does not work once the account is deactivated or changes role", async () => {
    const db = await freshDb();
    const el = await seed(db);
    const { token } = await createSetupLink(db, el.id, "chef");
    await setUserActive(db, el.id, false);
    expect(await findSetupLink(db, token)).toBeNull();

    await setUserActive(db, el.id, true);
    await db.query("UPDATE users SET role = 'fuehrung' WHERE id = $1", [el.id]);
    expect(await findSetupLink(db, token)).toBeNull();
  });

  it("knows no made-up or malformed token", async () => {
    const db = await freshDb();
    for (const token of ["nope", "", 42, null, "x".repeat(500)]) {
      expect(await findSetupLink(db, token)).toBeNull();
    }
  });
});

describe("revoking a setup link", () => {
  it("ends the open link and notes it in the system log", async () => {
    const db = await freshDb();
    const el = await seed(db);
    const { token } = await createSetupLink(db, el.id, "chef");

    await revokeSetupLink(db, el.id, "chef");

    expect(await findSetupLink(db, token)).toBeNull();
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "nutzer-einrichtungslink-widerrufen",
      actor: "chef",
      text: "Einrichtungslink für „el-nord“ widerrufen",
    });
  });

  it("says so when there is no open link", async () => {
    const db = await freshDb();
    const el = await seed(db);
    await expect(revokeSetupLink(db, el.id, "chef")).rejects.toThrow(
      new ValidationError("Es gibt keinen offenen Einrichtungslink."),
    );
  });
});

describe("open and recently used setup links", () => {
  it("tells until when a link is open, and which were used in the last 24 hours", async () => {
    const db = await freshDb();
    const el = await seed(db);
    const { token, expiresAt } = await createSetupLink(db, el.id, "chef");
    expect(await openSetupLinks(db)).toEqual(new Map([[el.id, expiresAt]]));
    expect(await recentlyUsedSetupLinks(db)).toEqual([]);

    await setUp(db, token);

    expect(await openSetupLinks(db)).toEqual(new Map());
    expect(await recentlyUsedSetupLinks(db)).toEqual([
      { username: "el-nord", usedAt: expect.any(Date) },
    ]);
    await db.query(
      "UPDATE passkey_setup_links SET used_at = now() - interval '25 hours'",
    );
    expect(await recentlyUsedSetupLinks(db)).toEqual([]);
  });
});
