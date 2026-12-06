import { serviceKey } from "@/server/settings/service-keys";

/** Der SMTP-Zugang für den Versand des Archivs per E-Mail. */
export interface SmtpConfig {
  host: string;
  port: number;
  /** Port 465 oder 2465: TLS von Anfang an; sonst STARTTLS, und zwar Pflicht. */
  secure: boolean;
  auth: { user: string; pass: string } | null;
  /** Absender, „adresse@example.org“ oder „Name <adresse@example.org>“. */
  from: string;
}

const DEFAULT_PORT = 587;
/**
 * Ports mit TLS von Anfang an: 465 und der Ausweichport 2465, den Anbieter wie
 * Scaleway anbieten, weil Hoster (etwa Hetzner Cloud) ausgehend 465 sperren.
 */
const IMPLICIT_TLS_PORTS = new Set([465, 2465]);

/**
 * Liest den SMTP-Zugang aus der Umgebung bzw. den Einstellungen (Umgebung
 * hat Vorrang, siehe {@link serviceKey}). Ist nichts gesetzt, ist der Versand
 * aus (`null`); eine halbe Konfiguration ist ein Fehler, damit sie nicht
 * unbemerkt nichts tut.
 */
export function smtpConfig(): SmtpConfig | null {
  const host = serviceKey("SMTP_HOST") ?? "";
  const port = serviceKey("SMTP_PORT") ?? "";
  const user = serviceKey("SMTP_USER") ?? "";
  const pass = serviceKey("SMTP_PASSWORD") ?? "";
  const from = serviceKey("SMTP_FROM") ?? "";
  if (!host && !port && !user && !pass && !from) return null;
  if (!host) throw new Error("SMTP_HOST fehlt.");
  const hostProblem = smtpHostProblem(host);
  if (hostProblem) throw new Error(hostProblem);
  const portProblem = port ? smtpPortProblem(port) : null;
  if (portProblem) throw new Error(portProblem);
  if (!from) throw new Error("SMTP_FROM (Absender) fehlt.");
  const fromProblem = smtpFromProblem(from);
  if (fromProblem) throw new Error(fromProblem);
  if (Boolean(user) !== Boolean(pass)) {
    throw new Error(
      user
        ? "SMTP_USER ist gesetzt, SMTP_PASSWORD fehlt."
        : "SMTP_PASSWORD ist gesetzt, SMTP_USER fehlt.",
    );
  }
  const portNumber = port ? Number(port) : DEFAULT_PORT;
  return {
    host,
    port: portNumber,
    secure: IMPLICIT_TLS_PORTS.has(portNumber),
    auth: user ? { user, pass } : null,
    from,
  };
}

/** Was an der SMTP-Konfiguration nicht stimmt, oder `null` (auch ohne Konfiguration). */
export function smtpConfigProblem(): string | null {
  try {
    smtpConfig();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Ob der Versand per E-Mail eingerichtet ist und so funktionieren kann. */
export function mailAvailable(): boolean {
  try {
    return smtpConfig() !== null;
  } catch {
    return false;
  }
}

/** Der Hinweis für Admins, wenn der SMTP-Zugang nur halb eingerichtet ist. */
export function mailProblem(): string | null {
  const problem = smtpConfigProblem();
  return problem
    ? `Der Versand per E-Mail ist falsch eingerichtet und bleibt aus: ${problem}`
    : null;
}

export function smtpHostProblem(host: string): string | null {
  return /^[A-Za-z0-9.-]+$/.test(host) && !host.startsWith(".")
    ? null
    : "SMTP_HOST ist nur der Name des Mailservers, ohne „smtp://“, Port oder Pfad.";
}

export function smtpPortProblem(port: string): string | null {
  const number = Number(port);
  return /^\d{1,5}$/.test(port) && number >= 1 && number <= 65535
    ? null
    : "SMTP_PORT ist eine Zahl von 1 bis 65535 (meist 587 oder 465, bei Hetzner 587, 2587 oder 2465).";
}

export function smtpFromProblem(from: string): string | null {
  const match = /^(?:([^<>"\r\n]*)<([^<>\s]+)>|([^<>\s]+))$/.exec(from.trim());
  const address = match?.[2] ?? match?.[3];
  return address && isMailAddress(address)
    ? null
    : "SMTP_FROM ist eine Adresse wie „lagefuehrung@example.org“ oder „Lageführung <lagefuehrung@example.org>“.";
}

/**
 * Ob `address` eine schlichte E-Mail-Adresse ist: ohne Anzeigenamen,
 * Leerzeichen, Zeilenumbrüche, Kommas und Klammern, also nichts, womit sich
 * ein Header oder ein weiterer Empfänger einschleusen ließe.
 */
export function isMailAddress(address: string): boolean {
  return (
    address.length <= 254 &&
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(
      address,
    )
  );
}
