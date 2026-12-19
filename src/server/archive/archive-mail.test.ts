import { createServer, type Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { forgetServiceKeys } from "@/server/settings/service-keys";
import { freshDb } from "@/test/db";
import { appendLateEntry } from "@/test/late-entry";
import {
  archiveMailPreset,
  MAIL_NOT_CONFIGURED,
  NO_ARCHIVE,
  OUTDATED_ARCHIVE,
  type OutgoingMail,
  type SendMail,
  sendArchiveMail,
  sendOverSmtp,
} from "./archive-mail";
import { createArchive, readArchivePdf } from "./archives";

const SMTP = {
  SMTP_HOST: "mail.example.org",
  SMTP_PORT: "",
  SMTP_USER: "lage",
  SMTP_PASSWORD: "geheim-1234",
  SMTP_FROM: "Lageführung <lage@example.org>",
};

function configureSmtp(values: Partial<typeof SMTP> = SMTP) {
  for (const name of Object.keys(SMTP)) {
    vi.stubEnv(name, values[name as keyof typeof SMTP] ?? "");
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
  forgetServiceKeys();
});

async function archived(db: Db, name = "Stadtlauf") {
  const op = await createFrameOperation(db, { name });
  await closeFrameOperation(db, op.id, "chef");
  await createArchive(db, op.id, "chef");
  return op;
}

/** Nimmt jede Nachricht an und merkt sie sich. */
function outbox() {
  const sent: OutgoingMail[] = [];
  const send: SendMail = async (_config, mail) => {
    sent.push(mail);
  };
  return { sent, send };
}

const mail = {
  recipients: [
    "Leitung@Example.org",
    " kv@example.org ",
    "leitung@example.org",
  ],
  subject: "Archiv 2026-001 Stadtlauf",
  text: "Guten Tag,\r\nanbei das Archiv.",
};

describe("sendArchiveMail", () => {
  it("sends the archive PDF as attachment and notes it in the technisches Einsatzprotokoll", async () => {
    configureSmtp();
    const db = await freshDb();
    const op = await archived(db);
    const { sent, send } = outbox();

    await sendArchiveMail(db, op.id, mail, "chef", send);

    const archive = await readArchivePdf(db, op.id);
    expect(sent).toEqual([
      {
        from: "Lageführung <lage@example.org>",
        to: ["leitung@example.org", "kv@example.org"],
        subject: "Archiv 2026-001 Stadtlauf",
        text: "Guten Tag,\nanbei das Archiv.",
        attachments: [
          {
            filename: "Stadtlauf - Archiv.pdf",
            content: archive?.pdf,
            contentType: "application/pdf",
          },
        ],
      },
    ]);
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "archiv-versendet",
      actor: "chef",
      text: `Archiv per E-Mail an leitung@example.org, kv@example.org gesendet (Betreff „Archiv 2026-001 Stadtlauf“, SHA-256 ${archive?.sha256})`,
    });
  });

  it("notes a refused mailing in the technisches Einsatzprotokoll and says why", async () => {
    configureSmtp();
    const db = await freshDb();
    const op = await archived(db);
    const refuse: SendMail = async () => {
      throw Object.assign(new Error("Invalid login: 535 5.7.8 Error"), {
        code: "EAUTH",
        response: "535 5.7.8 Error: authentication failed\r\nmore",
      });
    };

    await expect(
      sendArchiveMail(db, op.id, mail, "chef", refuse),
    ).rejects.toThrow(
      "Der Versand ist fehlgeschlagen: 535 5.7.8 Error: authentication failed",
    );

    const last = (await listLogEntries(db, op.id)).at(-1);
    expect(last).toMatchObject({
      kind: "archiv-versand-fehlgeschlagen",
      actor: "chef",
      text: "Versand des Archivs per E-Mail an leitung@example.org, kv@example.org fehlgeschlagen: 535 5.7.8 Error: authentication failed",
    });
    expect(JSON.stringify(last)).not.toContain("geheim-1234");
    expect((await archiveMailPreset(db)).suggestions).toEqual([]);
  });

  it("refuses without SMTP configuration, and names what is missing in a half one", async () => {
    const db = await freshDb();
    const op = await archived(db);
    const { sent, send } = outbox();

    configureSmtp({});
    await expect(
      sendArchiveMail(db, op.id, mail, "chef", send),
    ).rejects.toThrow(MAIL_NOT_CONFIGURED);
    configureSmtp({ SMTP_HOST: "mail.example.org" });
    await expect(
      sendArchiveMail(db, op.id, mail, "chef", send),
    ).rejects.toThrow("SMTP_FROM (Absender) fehlt.");
    expect(sent).toEqual([]);
  });

  it("refuses without an archive", async () => {
    configureSmtp();
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const { sent, send } = outbox();

    await expect(
      sendArchiveMail(db, op.id, mail, "chef", send),
    ).rejects.toThrow(NO_ARCHIVE);
    expect(sent).toEqual([]);
  });

  it.each([
    [{ ...mail, recipients: [] }, "Bitte mindestens einen Empfänger angeben."],
    [{ ...mail, recipients: "a@example.org" }, "Die Empfänger müssen"],
    [
      { ...mail, recipients: ["a@example.org\r\nBcc: b@example.org"] },
      "keine gültige E-Mail-Adresse",
    ],
    [
      { ...mail, recipients: ["Anna <a@example.org>"] },
      "keine gültige E-Mail-Adresse",
    ],
    [
      { ...mail, recipients: ["a@example.org, b@example.org"] },
      "keine gültige E-Mail-Adresse",
    ],
    [
      {
        ...mail,
        recipients: Array.from({ length: 21 }, (_, i) => `a${i}@example.org`),
      },
      "Höchstens 20 Empfänger",
    ],
    [{ ...mail, subject: " " }, "Bitte einen Betreff angeben."],
    [{ ...mail, subject: "Archiv\r\nBcc: b@example.org" }, "Der Betreff ist"],
    [{ ...mail, subject: "x".repeat(201) }, "Der Betreff ist"],
    [{ ...mail, text: 7 }, "Der Text muss Text sein."],
    [{ ...mail, text: "x".repeat(5001) }, "Der Text darf"],
    [{ ...mail, text: "a\u0000b" }, "Der Text darf"],
  ])("refuses a bad message %#", async (bad, message) => {
    configureSmtp();
    const db = await freshDb();
    const op = await archived(db);
    const { sent, send } = outbox();

    await expect(
      sendArchiveMail(db, op.id, bad as never, "chef", send),
    ).rejects.toThrow(message);
    expect(sent).toEqual([]);
  });

  it("refuses an archive that a late entry made outdated, until a new version exists", async () => {
    configureSmtp();
    const db = await freshDb();
    const op = await archived(db);
    await appendLateEntry(db, op.id);
    const { sent, send } = outbox();

    await expect(
      sendArchiveMail(db, op.id, mail, "chef", send),
    ).rejects.toThrow(OUTDATED_ARCHIVE);
    expect(sent).toEqual([]);

    await createArchive(db, op.id, "chef");
    await sendArchiveMail(db, op.id, mail, "chef", send);
    expect(sent).toHaveLength(1);
  });

  it("refuses an ID that is no UUID", async () => {
    configureSmtp();
    const db = await freshDb();
    await expect(
      sendArchiveMail(db, "7", mail, "chef", outbox().send),
    ).rejects.toThrow("Ungültige ID.");
  });
});

describe("archiveMailPreset", () => {
  it("presets no recipients, so no mail goes to those of another Rahmeneinsatz by mistake, and suggests all earlier ones", async () => {
    configureSmtp();
    const db = await freshDb();
    const op = await archived(db);
    const { send } = outbox();
    expect(await archiveMailPreset(db)).toEqual({
      recipients: [],
      suggestions: [],
    });

    await sendArchiveMail(
      db,
      op.id,
      { ...mail, recipients: ["alt@example.org", "kv@example.org"] },
      "chef",
      send,
    );
    await sendArchiveMail(
      db,
      op.id,
      { ...mail, recipients: ["leitung@example.org", "kv@example.org"] },
      "chef",
      send,
    );

    expect(await archiveMailPreset(db)).toEqual({
      recipients: [],
      suggestions: ["kv@example.org", "leitung@example.org", "alt@example.org"],
    });
  });
});

describe("sendOverSmtp", () => {
  it("never talks to a mail server that offers no STARTTLS: no login, no message", async () => {
    const commands: string[] = [];
    const sockets: Socket[] = [];
    const server = createServer((socket) => {
      sockets.push(socket);
      socket.write("220 mail.example.org ESMTP\r\n");
      socket.on("data", (data) => {
        for (const line of data.toString().split("\r\n").filter(Boolean)) {
          commands.push(line.split(" ")[0].toUpperCase());
          if (/^(EHLO|HELO)/i.test(line)) {
            socket.write("250-mail.example.org\r\n250 AUTH PLAIN LOGIN\r\n");
          } else if (/^STARTTLS/i.test(line)) {
            socket.write("454 TLS not available\r\n");
          } else if (/^QUIT/i.test(line)) {
            socket.end("221 bye\r\n");
          } else {
            socket.write("250 ok\r\n");
          }
        }
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const { port } = server.address() as { port: number };
    try {
      await expect(
        sendOverSmtp(
          {
            host: "127.0.0.1",
            port,
            secure: false,
            auth: { user: "lage", pass: "geheim-1234" },
            from: "lage@example.org",
          },
          {
            from: "lage@example.org",
            to: ["leitung@example.org"],
            subject: "Archiv",
            text: "x",
            attachments: [],
          },
        ),
      ).rejects.toThrow();
      expect(commands).not.toContain("AUTH");
      expect(commands).not.toContain("MAIL");
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
