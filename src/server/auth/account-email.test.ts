import { afterEach, describe, expect, it, vi } from "vitest";
import type { OutgoingMail } from "@/server/archive/archive-mail";
import type { Db } from "@/server/db/db";
import { forgetServiceKeys } from "@/server/settings/service-keys";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { freshDb } from "@/test/db";
import { insertHelferUser } from "@/test/sign-in";
import { WRONG_CURRENT_PASSWORD } from "./account-admin";
import {
  changeOwnEmail,
  emailChangedMailText,
  findEmail,
  notifyEmailChanged,
  parseEmail,
  setAccountEmail,
} from "./account-email";
import { hashPassword } from "./password";
import { LoginRateLimiter } from "./rate-limit";
import { insertUser, type Role } from "./users";

const IP = "192.0.2.7";
const PASSWORD = "das-richtige-passwort";
const generous = () => new LoginRateLimiter(1000, 1000);

afterEach(() => {
  vi.unstubAllEnvs();
  forgetServiceKeys();
});

async function account(db: Db, username: string, role: Role = "fuehrung") {
  return insertUser(db, {
    username,
    passwordHash: await hashPassword(PASSWORD),
    role,
  });
}

const logTexts = async (db: Db) =>
  (await listSystemLogEntries(db)).map((entry) => entry.text);

describe("parseEmail", () => {
  it("takes a plain address, trimmed, and nothing for empty", () => {
    expect(parseEmail(" anna@example.org ")).toBe("anna@example.org");
    expect(parseEmail("")).toBeNull();
    expect(parseEmail(null)).toBeNull();
    expect(() => parseEmail("anna")).toThrow(
      "„anna“ ist keine E-Mail-Adresse.",
    );
    expect(() => parseEmail("a@b.de, c@d.de")).toThrow();
    expect(() => parseEmail(42)).toThrow("Ungültige E-Mail-Adresse.");
  });
});

describe("setAccountEmail", () => {
  it("sets the address of Admin and Führung and records it", async () => {
    const db = await freshDb();
    const anna = await account(db, "anna");
    expect(
      await setAccountEmail(db, anna.id, "anna@example.org", "chef"),
    ).toEqual({
      username: "anna",
      firstName: null,
      previous: null,
      email: "anna@example.org",
    });
    expect(await findEmail(db, anna.id)).toBe("anna@example.org");
    expect(
      await setAccountEmail(db, anna.id, "anna@example.org", "chef"),
    ).toBeNull();
    await setAccountEmail(db, anna.id, "", "chef");
    expect(await findEmail(db, anna.id)).toBeNull();
    expect(await logTexts(db)).toEqual(
      expect.arrayContaining([
        "E-Mail-Adresse von „anna“ geändert",
        "E-Mail-Adresse von „anna“ entfernt",
      ]),
    );
  });

  it("leaves Helfer and function accounts alone", async () => {
    const db = await freshDb();
    const helfer = await insertHelferUser(db, "STMHannaHelfer", "x");
    const device = await account(db, "anzeige", "funktion");
    for (const id of [helfer.id, device.id]) {
      await expect(
        setAccountEmail(db, id, "x@example.org", "chef"),
      ).rejects.toThrow("Konto nicht gefunden.");
    }
  });
});

describe("changeOwnEmail", () => {
  it("needs the current password", async () => {
    const db = await freshDb();
    const anna = await account(db, "anna");
    await expect(
      changeOwnEmail(db, generous(), IP, anna.id, "falsch", "a@example.org"),
    ).rejects.toThrow(WRONG_CURRENT_PASSWORD);
    expect(await findEmail(db, anna.id)).toBeNull();
  });

  it("changes the address at once, for Helfer too", async () => {
    const db = await freshDb();
    const helfer = await insertHelferUser(
      db,
      "STMHannaHelfer",
      await hashPassword(PASSWORD),
    );
    await db.query("UPDATE users SET email = 'alt@example.org' WHERE id = $1", [
      helfer.id,
    ]);
    expect(
      await changeOwnEmail(
        db,
        generous(),
        IP,
        helfer.id,
        PASSWORD,
        "neu@example.org",
      ),
    ).toEqual({
      username: "STMHannaHelfer",
      firstName: "Hanna",
      previous: "alt@example.org",
      email: "neu@example.org",
    });
    expect(await logTexts(db)).toContain(
      "E-Mail-Adresse von „STMHannaHelfer“ geändert (selbst)",
    );
  });

  it("checks the address before the password", async () => {
    const db = await freshDb();
    const anna = await account(db, "anna");
    await expect(
      changeOwnEmail(db, generous(), IP, anna.id, "falsch", "kaputt"),
    ).rejects.toThrow("„kaputt“ ist keine E-Mail-Adresse.");
  });
});

describe("notifyEmailChanged", () => {
  const change = {
    username: "anna",
    firstName: null,
    previous: "alt@example.org",
    email: "neu@example.org",
  };

  it("tells the previous address", async () => {
    vi.stubEnv("SMTP_HOST", "mail.example.org");
    vi.stubEnv("SMTP_FROM", "lage@example.org");
    const sent: OutgoingMail[] = [];
    await notifyEmailChanged(change, async (_c, mail) => {
      sent.push(mail);
    });
    expect(sent).toEqual([
      expect.objectContaining({
        to: ["alt@example.org"],
        subject: "E-Mail-Adresse geändert – Einsatz-Anwendung",
      }),
    ]);
    await notifyEmailChanged(
      { ...change, previous: null },
      async (_c, mail) => {
        sent.push(mail);
      },
    );
    expect(sent).toHaveLength(1);
  });

  it("sends nothing without SMTP and swallows a failed send", async () => {
    const sent: OutgoingMail[] = [];
    await notifyEmailChanged(change, async (_c, mail) => {
      sent.push(mail);
    });
    expect(sent).toEqual([]);
    vi.stubEnv("SMTP_HOST", "mail.example.org");
    vi.stubEnv("SMTP_FROM", "lage@example.org");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await notifyEmailChanged(change, async () => {
      throw new Error("weg");
    });
    expect(error).toHaveBeenCalledOnce();
  });

  it("words removal and change differently", () => {
    expect(
      emailChangedMailText({ firstName: "Vico", username: "v", removed: true }),
    ).toContain("wurde entfernt.");
    expect(
      emailChangedMailText({ firstName: null, username: "v", removed: false }),
    ).toContain("gehen ab jetzt an die neue Adresse.");
  });
});
