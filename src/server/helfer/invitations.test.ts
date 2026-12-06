import { afterEach, describe, expect, it, vi } from "vitest";
import type { OutgoingMail } from "@/server/archive/archive-mail";
import { authenticate } from "@/server/auth/login";
import { insertSession } from "@/server/auth/sessions";
import type { Db } from "@/server/db/db";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import { forgetServiceKeys } from "@/server/settings/service-keys";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { freshDb } from "@/test/db";
import { createHelfer, listHelfer } from "./helfer";
import {
  createInvitation,
  findInvitation,
  INVITATION_INVALID,
  INVITATION_TTL_MS,
  invitationMailText,
  MAIL_NOT_CONFIGURED,
  mailInvitation,
  NO_MAIL_ADDRESS,
  redeemInvitation,
} from "./invitations";

const PASSWORD = "ein-gutes-langes-passwort";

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

async function vico(db: Db, email: string | null = null) {
  const unit = await createOrganizationalUnit(
    db,
    { name: "OV Steinheim", kind: "ortsverein", abbreviation: "STM" },
    "admin",
  );
  return createHelfer(
    db,
    {
      firstName: "Vico",
      lastName: "Vogelgesang",
      organizationalUnitId: unit.id,
      email,
    },
    "fuehrung",
  );
}

describe("createInvitation", () => {
  it("makes a link valid for 7 days and records it", async () => {
    const db = await freshDb();
    const { id } = await vico(db);
    const now = new Date();

    const { token, expiresAt } = await createInvitation(db, id, "fuehrung", {
      now,
    });

    expect(expiresAt.getTime() - now.getTime()).toBe(INVITATION_TTL_MS);
    expect(await findInvitation(db, token)).toMatchObject({
      userId: id,
      username: "STMVicoVogelgesang",
      firstName: "Vico",
    });
    expect((await listHelfer(db))[0].invitationUntil).toEqual(expiresAt);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "helfer-eingeladen",
      text: "Einladung für „STMVicoVogelgesang“ erzeugt, gültig 7 Tage",
    });
  });

  it("makes the previous link invalid", async () => {
    const db = await freshDb();
    const { id } = await vico(db);
    const first = await createInvitation(db, id, "fuehrung");
    await createInvitation(db, id, "fuehrung");
    expect(await findInvitation(db, first.token)).toBeNull();
  });

  it("refuses a deactivated Helfer and other accounts", async () => {
    const db = await freshDb();
    const { id } = await vico(db);
    await db.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [
      id,
    ]);
    await expect(createInvitation(db, id, "fuehrung")).rejects.toThrow(
      "Der Helfer ist deaktiviert.",
    );
  });
});

describe("redeemInvitation", () => {
  it("sets the password and gives the Helfer access", async () => {
    const db = await freshDb();
    const { id } = await vico(db);
    const { token } = await createInvitation(db, id, "fuehrung");

    expect(await redeemInvitation(db, token, PASSWORD)).toEqual({
      id,
      username: "STMVicoVogelgesang",
    });

    expect(
      await authenticate(db, "stmvicovogelgesang", PASSWORD),
    ).toMatchObject({ id, hasAccess: true });
    expect(await findInvitation(db, token)).toBeNull();
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "helfer-einladung-eingelöst",
      actor: "STMVicoVogelgesang",
    });
  });

  it("works once only", async () => {
    const db = await freshDb();
    const { id } = await vico(db);
    const { token } = await createInvitation(db, id, "fuehrung");
    await redeemInvitation(db, token, PASSWORD);
    await expect(redeemInvitation(db, token, PASSWORD)).rejects.toThrow(
      INVITATION_INVALID,
    );
  });

  it("ends earlier sessions when a Helfer sets a new password", async () => {
    const db = await freshDb();
    const { id } = await vico(db);
    await redeemInvitation(
      db,
      (await createInvitation(db, id, "fuehrung")).token,
      PASSWORD,
    );
    await insertSession(db, {
      token: "alt",
      userId: id,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await redeemInvitation(
      db,
      (await createInvitation(db, id, "fuehrung")).token,
      `${PASSWORD}-neu`,
    );
    const { rows } = await db.query(
      "SELECT 1 FROM sessions WHERE user_id = $1",
      [id],
    );
    expect(rows).toEqual([]);
  });

  it("refuses a weak password and keeps the link", async () => {
    const db = await freshDb();
    const { id } = await vico(db);
    const { token } = await createInvitation(db, id, "fuehrung");
    await expect(redeemInvitation(db, token, "kurz")).rejects.toThrow(
      "mindestens 12 Zeichen",
    );
    expect(await findInvitation(db, token)).not.toBeNull();
  });

  it("refuses an expired link", async () => {
    const db = await freshDb();
    const { id } = await vico(db);
    const { token } = await createInvitation(db, id, "fuehrung", {
      now: new Date(Date.now() - INVITATION_TTL_MS - 1000),
    });
    await expect(redeemInvitation(db, token, PASSWORD)).rejects.toThrow(
      INVITATION_INVALID,
    );
  });
});

describe("mailInvitation", () => {
  it("sends the link to the Helfer's address", async () => {
    configureSmtp();
    const db = await freshDb();
    const { id } = await vico(db, "vico@example.org");
    const sent: OutgoingMail[] = [];

    await mailInvitation(
      db,
      id,
      "fuehrung",
      "https://einsatz.example.org",
      async (_, mail) => {
        sent.push(mail);
      },
    );

    expect(sent).toMatchObject([
      {
        to: ["vico@example.org"],
        subject: "Einladung zur Einsatz-Anwendung",
      },
    ]);
    const token = /\/einladung\/(\S+)/.exec(sent[0].text)?.[1];
    expect(await findInvitation(db, token)).toMatchObject({ userId: id });
    expect(sent[0].text).toContain("Dein Nutzername: STMVicoVogelgesang");
    expect((await listSystemLogEntries(db))[0].text).toBe(
      "Einladung für „STMVicoVogelgesang“ per E-Mail verschickt, gültig 7 Tage",
    );
  });

  it("leaves no valid link when sending fails", async () => {
    configureSmtp();
    const db = await freshDb();
    const { id } = await vico(db, "vico@example.org");
    await expect(
      mailInvitation(db, id, "fuehrung", "https://x.example.org", async () => {
        throw new Error("550 nein");
      }),
    ).rejects.toThrow("Der Versand ist fehlgeschlagen: 550 nein");
    expect((await listHelfer(db))[0].invitationUntil).toBeNull();
  });

  it("refuses without an address or without SMTP", async () => {
    const db = await freshDb();
    const { id } = await vico(db);
    await expect(
      mailInvitation(
        db,
        id,
        "fuehrung",
        "https://x.example.org",
        async () => {},
      ),
    ).rejects.toThrow(NO_MAIL_ADDRESS);
    await db.query("UPDATE users SET email = 'v@example.org' WHERE id = $1", [
      id,
    ]);
    await expect(
      mailInvitation(
        db,
        id,
        "fuehrung",
        "https://x.example.org",
        async () => {},
      ),
    ).rejects.toThrow(MAIL_NOT_CONFIGURED);
  });
});

describe("invitationMailText", () => {
  it("names the link, the username and the last day", () => {
    expect(
      invitationMailText({
        firstName: "Vico",
        username: "STMVicoVogelgesang",
        url: "https://x/einladung/abc",
        expiresAt: new Date("2026-12-13T21:00:00Z"),
      }),
    ).toContain("Der Link gilt einmal und bis zum 13. Dezember 2026.");
  });
});
