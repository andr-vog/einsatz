import { openSecret, sealSecret } from "@/server/auth/secret-box";
import type { Queryable } from "@/server/db/db";
import {
  smtpFromProblem,
  smtpHostProblem,
  smtpPortProblem,
} from "@/server/mail/smtp-config";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { traccarUrlProblem } from "@/server/traccar/traccar-config";
import { ValidationError } from "@/server/validation";

/**
 * Die Schlüssel für externe Dienste, die Admins unter Einstellungen pflegen
 * können. Der Name ist zugleich die Umgebungsvariable, die Vorrang hat.
 * `secret`: Der Wert wird nie wieder gezeigt (höchstens seine letzten vier
 * Zeichen bei langen Werten); sonst steht er offen da. Infrastruktur-
 * Geheimnisse (Datenbank-URLs, AUTH_ENCRYPTION_KEY, PROXY_SECRET) gehören
 * bewusst nicht dazu: Wer sie ändern kann, kann die Anwendung aussperren.
 */
export const SERVICE_KEYS = {
  W3W_API_KEY: {
    label: "What3Words-API-Schlüssel",
    service: "What3Words",
    secret: true,
  },
  TRACCAR_URL: { label: "Traccar-URL", service: "Traccar", secret: false },
  TRACCAR_TOKEN: { label: "Traccar-Token", service: "Traccar", secret: true },
  TRACCAR_USER: {
    label: "Traccar-Benutzer",
    service: "Traccar",
    secret: false,
  },
  TRACCAR_PASSWORD: {
    label: "Traccar-Passwort",
    service: "Traccar",
    secret: true,
  },
  SMTP_HOST: { label: "SMTP-Server", service: "E-Mail", secret: false },
  SMTP_PORT: {
    label: "SMTP-Port (587, 465 oder 2465)",
    service: "E-Mail",
    secret: false,
  },
  SMTP_USER: { label: "SMTP-Benutzer", service: "E-Mail", secret: false },
  SMTP_PASSWORD: {
    label: "SMTP-Passwort",
    service: "E-Mail",
    secret: true,
  },
  SMTP_FROM: { label: "Absender", service: "E-Mail", secret: false },
} as const;

export type ServiceKeyName = keyof typeof SERVICE_KEYS;

const NAMES = Object.keys(SERVICE_KEYS) as ServiceKeyName[];
const MAX_LENGTH = 2000;
/** Ab dieser Länge zeigt die Übersicht die letzten vier Zeichen eines Geheimnisses. */
const HINT_FROM_LENGTH = 20;

const isName = (name: unknown): name is ServiceKeyName =>
  typeof name === "string" && Object.hasOwn(SERVICE_KEYS, name);

/** Der Kontext beim Verschlüsseln: Ein Wert lässt sich nicht in eine andere Zeile kopieren. */
const contextOf = (name: ServiceKeyName) => `service_keys.${name}`;

/**
 * Die entschlüsselten Werte aus der Datenbank, prozessweit an globalThis
 * gepinnt wie der Event-Bus: Dienste lesen sie synchron, Änderungen im Admin
 * wirken sofort, ohne Neustart.
 */
const store = globalThis as unknown as {
  __einsatzServiceKeys?: Map<ServiceKeyName, string>;
};
const stored = () => {
  store.__einsatzServiceKeys ??= new Map();
  return store.__einsatzServiceKeys;
};

const fromEnvironment = (name: ServiceKeyName): string | null =>
  process.env[name]?.trim() || null;

/**
 * Der Wert eines Schlüssels: die Umgebungsvariable gleichen Namens, wenn sie
 * gesetzt ist, sonst der im Admin hinterlegte; ohne beides `null`.
 */
export function serviceKey(name: ServiceKeyName): string | null {
  return fromEnvironment(name) ?? stored().get(name) ?? null;
}

/**
 * Lädt die hinterlegten Schlüssel (beim Start und beim Öffnen der
 * Einstellungen). Ein Wert, der sich nicht öffnen lässt (anderer
 * AUTH_ENCRYPTION_KEY, verschobene Zeile), bleibt unbeachtet; das Log nennt
 * nur seinen Namen.
 */
export async function loadServiceKeys(db: Queryable): Promise<void> {
  const { rows } = await db.query<{ name: ServiceKeyName; sealed: string }>(
    "SELECT name, sealed FROM service_keys",
  );
  const next = new Map<ServiceKeyName, string>();
  for (const { name, sealed } of rows) {
    try {
      next.set(name, openSecret(sealed, contextOf(name)));
    } catch {
      console.warn(
        `Schlüssel ${name} lässt sich nicht entschlüsseln und bleibt unbeachtet.`,
      );
    }
  }
  store.__einsatzServiceKeys = next;
}

/** Vergisst die geladenen Schlüssel; für Tests. */
export function forgetServiceKeys(): void {
  store.__einsatzServiceKeys = undefined;
}

function checkedValue(name: unknown, value: unknown): string {
  if (!isName(name)) throw new ValidationError("Unbekannter Schlüssel.");
  const { label } = SERVICE_KEYS[name];
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) throw new ValidationError(`„${label}“ darf nicht leer sein.`);
  if (trimmed.length > MAX_LENGTH) {
    throw new ValidationError(
      `„${label}“ darf höchstens ${MAX_LENGTH} Zeichen lang sein.`,
    );
  }
  // biome-ignore lint/suspicious/noControlCharactersInRegex: genau die sind gemeint
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new ValidationError(`„${label}“ enthält Steuerzeichen.`);
  }
  const check: Partial<
    Record<ServiceKeyName, (value: string) => string | null>
  > = {
    TRACCAR_URL: traccarUrlProblem,
    SMTP_HOST: smtpHostProblem,
    SMTP_PORT: smtpPortProblem,
    SMTP_FROM: smtpFromProblem,
  };
  const problem = check[name]?.(trimmed);
  if (problem) throw new ValidationError(problem);
  return trimmed;
}

/**
 * Hinterlegt einen Schlüssel verschlüsselt und hält die Änderung im
 * Systemprotokoll fest, ohne den Wert. Wirkt sofort in diesem Prozess.
 */
export async function setServiceKey(
  db: Queryable,
  name: ServiceKeyName,
  value: string,
  actor: string,
): Promise<void> {
  const plain = checkedValue(name, value);
  await db.query(
    `INSERT INTO service_keys (name, sealed, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (name) DO UPDATE
       SET sealed = EXCLUDED.sealed, updated_by = EXCLUDED.updated_by,
           updated_at = now()`,
    [name, sealSecret(plain, contextOf(name)), actor],
  );
  stored().set(name, plain);
  await appendSystemLogEntry(db, {
    kind: "einstellung-geändert",
    actor,
    text: `Schlüssel „${SERVICE_KEYS[name].label}“ (${name}) gesetzt`,
  });
}

/** Entfernt einen hinterlegten Schlüssel; nur eine echte Änderung kommt ins Protokoll. */
export async function clearServiceKey(
  db: Queryable,
  name: ServiceKeyName,
  actor: string,
): Promise<void> {
  if (!isName(name)) throw new ValidationError("Unbekannter Schlüssel.");
  const { rows } = await db.query(
    "DELETE FROM service_keys WHERE name = $1 RETURNING 1",
    [name],
  );
  stored().delete(name);
  if (rows.length === 0) return;
  await appendSystemLogEntry(db, {
    kind: "einstellung-geändert",
    actor,
    text: `Schlüssel „${SERVICE_KEYS[name].label}“ (${name}) entfernt`,
  });
}

/** Was die Einstellungen über einen Schlüssel zeigen dürfen; nie ein Geheimnis. */
export interface ServiceKeyStatus {
  name: ServiceKeyName;
  label: string;
  service: string;
  secret: boolean;
  /** Woher der wirksame Wert kommt; `null`, wenn keiner gesetzt ist. */
  source: "umgebung" | "admin" | null;
  /** Der Wert, wenn er kein Geheimnis ist; bei langen Geheimnissen „…abcd“. */
  shown: string | null;
  /** Ob zusätzlich ein Wert im Admin hinterlegt ist (bei Vorrang der Umgebung unwirksam). */
  storedInAdmin: boolean;
  /** Wann der hinterlegte Wert zuletzt geändert wurde (ISO), sonst `null`. */
  updatedAt: string | null;
  updatedBy: string | null;
}

/** Der Stand aller Schlüssel für die Einstellungen; lädt sie dabei neu. */
export async function listServiceKeys(
  db: Queryable,
): Promise<ServiceKeyStatus[]> {
  await loadServiceKeys(db);
  const { rows } = await db.query<{
    name: ServiceKeyName;
    updated_at: Date;
    updated_by: string;
  }>("SELECT name, updated_at, updated_by FROM service_keys");
  const meta = new Map(rows.map((row) => [row.name, row]));
  return NAMES.map((name) => {
    const { label, service, secret } = SERVICE_KEYS[name];
    const env = fromEnvironment(name);
    const admin = stored().get(name) ?? null;
    const value = env ?? admin;
    const row = meta.get(name);
    let shown: string | null = null;
    if (value && !secret) shown = value;
    if (value && secret && !env && value.length >= HINT_FROM_LENGTH) {
      shown = `…${value.slice(-4)}`;
    }
    return {
      name,
      label,
      service,
      secret,
      source: env ? "umgebung" : admin ? "admin" : null,
      shown,
      storedInAdmin: admin !== null,
      updatedAt: row ? new Date(row.updated_at).toISOString() : null,
      updatedBy: row?.updated_by ?? null,
    };
  });
}
