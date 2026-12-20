import { createTransport } from "nodemailer";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import {
  isMailAddress,
  mailProblem,
  type SmtpConfig,
  smtpConfig,
} from "@/server/mail/smtp-config";
import { assertUuid, ValidationError } from "@/server/validation";
import {
  archiveFileName,
  archiveVersionName,
  readArchivePdf,
} from "./archives";

/** Was der Versand-Dialog schickt. */
export interface ArchiveMail {
  recipients: string[];
  subject: string;
  text: string;
}

/** Eine fertige Nachricht mit dem Archiv als Anhang. */
export interface OutgoingMail {
  from: string;
  to: string[];
  subject: string;
  text: string;
  attachments: { filename: string; content: Buffer; contentType: string }[];
}

/** Schickt eine Nachricht ab; wirft, wenn der Mailserver sie nicht annimmt. */
export type SendMail = (
  config: SmtpConfig,
  mail: OutgoingMail,
) => Promise<void>;

/** Was der Dialog vorbelegt und vorschlägt. */
export interface ArchiveMailPreset {
  /** Vorbelegte Empfänger: keine (Spezifikation 27). */
  recipients: string[];
  /** Alle bisherigen Empfänger, zuletzt benutzte zuerst. */
  suggestions: string[];
}

export const MAX_RECIPIENTS = 20;
export const MAX_SUBJECT = 200;
export const MAX_TEXT = 5000;

const SUGGESTIONS = 50;

export const MAIL_NOT_CONFIGURED =
  "Der Versand per E-Mail ist nicht eingerichtet.";
export const NO_ARCHIVE =
  "Es gibt noch kein Archiv-PDF. Bitte zuerst „Archiv erzeugen“.";

/** Nach einem Nachtrag fehlt dem neuesten Archiv-PDF ein Eintrag. */
export const OUTDATED_ARCHIVE =
  "Nach dem Archiv kam noch ein Nachtrag. Bitte zuerst „Archiv erzeugen“; dann geht die neue Fassung.";

/** Der Versand über SMTP; Port 465 mit TLS von Anfang an, sonst nur mit STARTTLS. */
export const sendOverSmtp: SendMail = async (config, mail) => {
  const transport = createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure,
    auth: config.auth ?? undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  try {
    await transport.sendMail({ ...mail, from: config.from });
  } finally {
    transport.close();
  }
};

/**
 * Verschickt das Archiv-PDF eines abgeschlossenen Rahmeneinsatzes an die
 * angegebenen Empfänger und hält jeden Versand im technischen
 * Einsatzprotokoll fest, auch einen gescheiterten. Nur das Archiv (ETB und
 * technisches Protokoll), nie Patientenprotokolle: Gesundheitsdaten gehen
 * nicht per E-Mail.
 */
export async function sendArchiveMail(
  db: Db,
  frameOperationId: string,
  mail: ArchiveMail,
  actor: string,
  send: SendMail = sendOverSmtp,
): Promise<void> {
  assertUuid(frameOperationId);
  const { recipients, subject, text } = checkedMail(mail);
  let config: SmtpConfig | null;
  try {
    config = smtpConfig();
  } catch {
    throw new ValidationError(mailProblem() ?? MAIL_NOT_CONFIGURED);
  }
  if (!config) throw new ValidationError(MAIL_NOT_CONFIGURED);
  // PDF, Fassung und Aktualität aus einer Abfrage: Geprüft wird genau die
  // Fassung, die verschickt wird, auch wenn gleichzeitig eine neue entsteht.
  const archive = await readArchivePdf(db, frameOperationId);
  if (!archive) throw new ValidationError(NO_ARCHIVE);
  if (archive.outdated) throw new ValidationError(OUTDATED_ARCHIVE);
  const version = `Fassung ${archive.version}`;

  const to = recipients.join(", ");
  try {
    await send(config, {
      from: config.from,
      to: recipients,
      subject,
      text,
      attachments: [
        {
          filename: archiveFileName(archiveVersionName(archive)),
          content: archive.pdf,
          contentType: "application/pdf",
        },
      ],
    });
  } catch (error) {
    const reason = failureReason(error);
    await appendLogEntry(db, {
      frameOperationId,
      kind: "archiv-versand-fehlgeschlagen",
      actor,
      text: `Versand des Archivs (${version}) per E-Mail an ${to} fehlgeschlagen: ${reason}`,
    });
    throw new ValidationError(`Der Versand ist fehlgeschlagen: ${reason}`);
  }
  await db.transaction(async (tx) => {
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "archiv-versendet",
      actor,
      text: `Archiv (${version}) per E-Mail an ${to} gesendet (Betreff „${subject}“, SHA-256 ${archive.sha256})`,
    });
    await rememberRecipients(tx, recipients);
  });
}

/**
 * Vorschläge aus den bisherigen Versänden, die jüngsten zuerst. Vorbelegt
 * wird niemand: Die Empfänger des letzten Versands gehörten oft zu einem
 * anderen Rahmeneinsatz (Spezifikation 27).
 */
export async function archiveMailPreset(
  db: Queryable,
): Promise<ArchiveMailPreset> {
  const { rows } = await db.query<{ address: string }>(
    `SELECT address FROM archive_mail_recipients
      ORDER BY last_mailing DESC, address
      LIMIT ${SUGGESTIONS}`,
  );
  return { recipients: [], suggestions: rows.map((row) => row.address) };
}

async function rememberRecipients(db: Queryable, recipients: string[]) {
  const {
    rows: [{ mailing }],
  } = await db.query<{ mailing: string }>(
    "SELECT nextval('archive_mailings') AS mailing",
  );
  await db.query(
    `INSERT INTO archive_mail_recipients (address, last_mailing)
     SELECT unnest($1::text[]), $2
     ON CONFLICT (address) DO UPDATE
       SET last_mailing = EXCLUDED.last_mailing, last_sent_at = now()`,
    [recipients, Number(mailing)],
  );
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: genau die sind gemeint
const CONTROL = /[\u0000-\u001f\u007f]/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: genau die sind gemeint
const CONTROL_IN_TEXT = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

function checkedMail(mail: unknown): ArchiveMail {
  if (typeof mail !== "object" || mail === null) {
    throw new ValidationError("Ungültige Nachricht.");
  }
  const { recipients, subject, text } = mail as Record<string, unknown>;
  if (
    !Array.isArray(recipients) ||
    recipients.some((r) => typeof r !== "string")
  ) {
    throw new ValidationError(
      "Die Empfänger müssen eine Liste von Adressen sein.",
    );
  }
  const addresses = [
    ...new Set(
      (recipients as string[])
        .map((r) => r.trim().toLowerCase())
        .filter((r) => r !== ""),
    ),
  ];
  if (addresses.length === 0) {
    throw new ValidationError("Bitte mindestens einen Empfänger angeben.");
  }
  if (addresses.length > MAX_RECIPIENTS) {
    throw new ValidationError(
      `Höchstens ${MAX_RECIPIENTS} Empfänger auf einmal.`,
    );
  }
  const invalid = addresses.find((a) => !isMailAddress(a));
  if (invalid !== undefined) {
    throw new ValidationError(
      `„${invalid.replace(/\s+/g, " ").slice(0, 80)}“ ist keine gültige E-Mail-Adresse.`,
    );
  }
  if (typeof subject !== "string" || subject.trim() === "") {
    throw new ValidationError("Bitte einen Betreff angeben.");
  }
  if (subject.length > MAX_SUBJECT || CONTROL.test(subject)) {
    throw new ValidationError(
      `Der Betreff ist eine Zeile mit höchstens ${MAX_SUBJECT} Zeichen.`,
    );
  }
  if (typeof text !== "string") {
    throw new ValidationError("Der Text muss Text sein.");
  }
  const body = text.replace(/\r\n?/g, "\n");
  if (body.length > MAX_TEXT || CONTROL_IN_TEXT.test(body)) {
    throw new ValidationError(
      `Der Text darf höchstens ${MAX_TEXT} Zeichen lang sein und keine Steuerzeichen enthalten.`,
    );
  }
  return { recipients: addresses, subject: subject.trim(), text: body };
}

/**
 * Warum der Mailserver ablehnte, kurz und ohne Zugangsdaten: die Antwort des
 * Servers bzw. der Fehlercode, nie die ganze Fehlermeldung mit Stack.
 */
export function failureReason(error: unknown): string {
  const { response, code, message } = (error ?? {}) as {
    response?: unknown;
    code?: unknown;
    message?: unknown;
  };
  const raw =
    (typeof response === "string" && response) ||
    (typeof message === "string" && message) ||
    (typeof code === "string" && code) ||
    "unbekannter Fehler";
  const line = raw.split(/\r?\n/)[0].trim();
  return line.length > 200 ? `${line.slice(0, 200)}…` : line;
}
