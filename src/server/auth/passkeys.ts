import { randomUUID } from "node:crypto";
import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { Db, Queryable } from "@/server/db/db";
import { truncatedIp } from "@/server/http/ip-address";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { assertUuid, trimmedText, ValidationError } from "@/server/validation";
import type { LoginRateLimiter } from "./rate-limit";
import { findUserById, type User } from "./users";
import type { WebAuthnConfig } from "./webauthn-config";

/** Ein Passkey, wie die Kontoseite ihn zeigt. */
export interface Passkey {
  id: string;
  name: string;
  createdAt: Date;
  lastUsedAt: Date | null;
}

/** So lange gilt eine Abfrage zur Registrierung oder Anmeldung. */
export const PASSKEY_CHALLENGE_TTL_MS = 5 * 60_000;

export const MAX_PASSKEY_NAME_LENGTH = 100;

/**
 * Höchstens so viele Anmelde-Abfragen sind zugleich offen. Sie entstehen ohne
 * Anmeldung; die Grenze hält die Tabelle klein, auch wenn jemand sie von
 * vielen Adressen aus flutet. Eine neue Abfrage verdrängt dann die älteste:
 * Wer die Tabelle füllt, sperrt so niemanden aus, sondern müsste schneller
 * nachfüllen, als sich jemand mit Passkey anmeldet.
 */
export const MAX_OPEN_LOGIN_CHALLENGES = 10_000;

/** Höchstens so viele Passkeys je Konto. */
export const MAX_PASSKEYS_PER_USER = 20;

export const PASSKEY_NOT_ADDED =
  "Der Passkey ließ sich nicht hinzufügen. Bitte erneut versuchen.";

/**
 * Die Schlüsselarten, die ein neuer Passkey haben darf: ES256 (COSE -7) und
 * RS256 (-257), ohne Ed25519 (-8), das `@simplewebauthn/server` sonst zuerst
 * anbietet. Proton Pass legt Ed25519-Passkeys an, kann mit ihnen aber nicht
 * anmelden (AuthenticatorError 38): Die Abfrage öffnet sich dann wieder und
 * wieder. ES256 können alle Geräte.
 */
const SUPPORTED_ALGORITHMS = [-7, -257];

type Purpose = "registrierung" | "anmeldung";

/**
 * Optionen für `navigator.credentials.create()`: ein Passkey für `user`, der
 * die Identität am Gerät prüft (PIN, Fingerabdruck, Gesicht), weil er
 * Passwort und zweiten Faktor ersetzt. Schon vorhandene Passkeys des Kontos
 * lehnt das Gerät ab.
 */
export async function passkeyRegistrationOptions(
  db: Queryable,
  user: { id: string; username: string },
  config: WebAuthnConfig,
): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const { rows } = await db.query<{
    credential_id: string;
    transports: string[];
  }>("SELECT credential_id, transports FROM passkeys WHERE user_id = $1", [
    user.id,
  ]);
  const options = await generateRegistrationOptions({
    rpName: config.rpName,
    rpID: config.rpId,
    userName: user.username,
    userID: userHandle(user.id),
    timeout: PASSKEY_CHALLENGE_TTL_MS,
    attestationType: "none",
    excludeCredentials: rows.map((row) => ({
      id: row.credential_id,
      transports: row.transports,
    })),
    authenticatorSelection: {
      residentKey: "required",
      userVerification: "required",
    },
    supportedAlgorithmIDs: SUPPORTED_ALGORITHMS,
  });
  await storeChallenge(db, options.challenge, "registrierung", user.id);
  return options;
}

/**
 * Prüft die Antwort des Geräts auf {@link passkeyRegistrationOptions} und
 * speichert den Passkey unter `name`. Die Abfrage gilt nur einmal und nur
 * für `user`. Wirft eine `ValidationError` mit einer Meldung für den Nutzer.
 * `guard` läuft vor dem Speichern in derselben Transaktion, unter der Sperre
 * der Nutzerzeile; wirft er, entsteht kein Passkey.
 */
export async function addPasskey(
  db: Db,
  user: { id: string; username: string },
  name: unknown,
  response: unknown,
  config: WebAuthnConfig,
  guard?: (tx: Queryable) => Promise<void>,
): Promise<Passkey> {
  const label = trimmedText(name, "Die Bezeichnung", MAX_PASSKEY_NAME_LENGTH);
  if (!label) throw new ValidationError("Bitte eine Bezeichnung angeben.");
  let credential: {
    id: string;
    publicKey: Uint8Array;
    counter: number;
    transports?: string[];
  };
  try {
    const verified = await verifyRegistrationResponse({
      response: response as RegistrationResponseJSON,
      expectedChallenge: (challenge) =>
        consumeChallenge(db, challenge, "registrierung", user.id),
      expectedOrigin: config.origins,
      expectedRPID: config.rpId,
      requireUserVerification: true,
    });
    if (!verified.verified) throw new ValidationError(PASSKEY_NOT_ADDED);
    credential = verified.registrationInfo.credential;
  } catch (error) {
    if (isDatabaseError(error)) throw error;
    throw new ValidationError(PASSKEY_NOT_ADDED);
  }
  return db.transaction(async (tx) => {
    // Die Nutzerzeile sperren, damit gleichzeitige Registrierungen die
    // Höchstzahl nicht gemeinsam überschreiten.
    await tx.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [user.id]);
    await guard?.(tx);
    const { rows: counted } = await tx.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM passkeys WHERE user_id = $1",
      [user.id],
    );
    if (counted[0].n >= MAX_PASSKEYS_PER_USER) {
      throw new ValidationError(
        `Mehr als ${MAX_PASSKEYS_PER_USER} Passkeys je Konto gehen nicht.`,
      );
    }
    const { rows } = await tx.query<PasskeyRow>(
      `INSERT INTO passkeys
         (id, user_id, credential_id, public_key, counter, transports, name)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (credential_id) DO NOTHING
       RETURNING ${COLUMNS}`,
      [
        randomUUID(),
        user.id,
        credential.id,
        Buffer.from(credential.publicKey),
        credential.counter,
        credential.transports ?? [],
        label,
      ],
    );
    if (!rows[0]) {
      throw new ValidationError("Dieser Passkey ist schon hinterlegt.");
    }
    await appendSystemLogEntry(tx, {
      kind: "nutzer-passkey-hinzugefügt",
      actor: user.username,
      text: `Passkey „${label}“ für „${user.username}“ hinzugefügt`,
    });
    return toPasskey(rows[0]);
  });
}

/** Die Passkeys eines Kontos, älteste zuerst. */
export async function listPasskeys(
  db: Queryable,
  userId: string,
): Promise<Passkey[]> {
  const { rows } = await db.query<PasskeyRow>(
    `SELECT ${COLUMNS} FROM passkeys WHERE user_id = $1 ORDER BY created_at, id`,
    [userId],
  );
  return rows.map(toPasskey);
}

/**
 * Die Passkeys aller Konten je Nutzer-ID, älteste zuerst; Konten ohne
 * Passkey fehlen.
 */
export async function listPasskeysByUser(
  db: Queryable,
): Promise<Map<string, Passkey[]>> {
  const { rows } = await db.query<PasskeyRow & { user_id: string }>(
    `SELECT ${COLUMNS}, user_id FROM passkeys ORDER BY created_at, id`,
  );
  const byUser = new Map<string, Passkey[]>();
  for (const row of rows) {
    const list = byUser.get(row.user_id) ?? [];
    list.push(toPasskey(row));
    byUser.set(row.user_id, list);
  }
  return byUser;
}

/**
 * Löscht einen Passkey eines Kontos; das Gerät meldet sich damit nicht mehr
 * an. `actor` ist, wer ihn entfernt: das Konto selbst oder ein Admin.
 */
export async function deletePasskey(
  db: Db,
  user: { id: string; username: string },
  id: unknown,
  actor: string = user.username,
): Promise<void> {
  assertUuid(id);
  await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ name: string }>(
      "DELETE FROM passkeys WHERE id = $1 AND user_id = $2 RETURNING name",
      [id, user.id],
    );
    if (!rows[0]) throw new ValidationError("Passkey nicht gefunden.");
    await appendSystemLogEntry(tx, {
      kind: "nutzer-passkey-entfernt",
      actor,
      text: `Passkey „${rows[0].name}“ von „${user.username}“ entfernt`,
    });
  });
}

/**
 * Löscht alle Passkeys eines Kontos, wenn ein Admin Passwort, zweiten Faktor
 * oder Rolle zurücksetzt: Ein Gerät, das jemand anderes hinterlegt hat, meldet
 * sich danach nicht mehr an. Liefert, wie viele es waren; das Systemprotokoll
 * schreibt der Aufrufer.
 */
export async function removeAllPasskeys(
  db: Queryable,
  userId: string,
): Promise<number> {
  const { rows } = await db.query(
    "DELETE FROM passkeys WHERE user_id = $1 RETURNING id",
    [userId],
  );
  return rows.length;
}

/** Zusatz für das Systemprotokoll, wenn Passkeys entfernt wurden. */
export const passkeysRemovedNote = (count: number): string =>
  count === 0
    ? ""
    : `, ${count} ${count === 1 ? "Passkey" : "Passkeys"} entfernt`;

/**
 * Optionen für `navigator.credentials.get()` bei der Anmeldung: ohne
 * Nutzername, das Gerät bietet seine Passkeys für diese Seite an. Sind schon
 * {@link MAX_OPEN_LOGIN_CHALLENGES} Abfragen offen, fallen die ältesten weg.
 */
export async function passkeyLoginOptions(
  db: Queryable,
  config: WebAuthnConfig,
): Promise<PublicKeyCredentialRequestOptionsJSON> {
  await db.query(
    `DELETE FROM webauthn_challenges WHERE challenge IN (
       SELECT challenge FROM webauthn_challenges
        WHERE purpose = 'anmeldung'
        ORDER BY expires_at DESC, challenge
       OFFSET $1)`,
    [MAX_OPEN_LOGIN_CHALLENGES - 1],
  );
  const options = await generateAuthenticationOptions({
    rpID: config.rpId,
    timeout: PASSKEY_CHALLENGE_TTL_MS,
    userVerification: "required",
  });
  await storeChallenge(db, options.challenge, "anmeldung", null);
  return options;
}

export type PasskeyLogin =
  | { status: "ok"; user: User }
  | { status: "rate-limited" }
  | { status: "invalid" };

/**
 * Ein Anmeldeversuch mit Passkey, gezählt gegen das Login-Limit. Er ersetzt
 * Passwort und zweiten Faktor und gilt auch während einer Kontosperre, die
 * nur die Passwort-Anmeldung betrifft; ein Fehlversuch zählt deshalb nicht
 * für die Sperre. Fehlversuche stehen im Systemprotokoll.
 */
export async function attemptPasskeyLogin(
  db: Db,
  limiter: LoginRateLimiter,
  ip: string,
  response: unknown,
  config: WebAuthnConfig,
): Promise<PasskeyLogin> {
  const credentialId =
    typeof response === "object" &&
    response !== null &&
    "id" in response &&
    typeof response.id === "string" &&
    response.id.length <= 1366
      ? response.id
      : null;
  // Keine Antwort eines Geräts: weder prüfen noch protokollieren.
  if (!credentialId) return { status: "invalid" };
  const stored = await findPasskey(db, credentialId);
  const user = stored ? await findUserById(db, stored.user_id) : null;
  let deactivated = false;
  const attempt = await limiter.attempt(ip, user?.username ?? "", async () => {
    if (!stored || !user) return null;
    const counter = await verifiedCounter(db, stored, response, config);
    if (counter === null) return null;
    if (!user.active) {
      deactivated = true;
      return null;
    }
    await db.query(
      "UPDATE passkeys SET counter = $2, last_used_at = now() WHERE id = $1",
      [stored.id, counter],
    );
    return user;
  });
  if (attempt.status === "rate-limited") return attempt;
  if (attempt.result) return { status: "ok", user: attempt.result };
  await appendSystemLogEntry(db, {
    kind: "anmeldung-fehlgeschlagen",
    actor: user?.username ?? null,
    text: user
      ? `Anmeldung von „${user.username}“ mit Passkey fehlgeschlagen${deactivated ? " (Konto deaktiviert)" : ""}`
      : "Anmeldung mit unbekanntem Passkey fehlgeschlagen",
    ip: truncatedIp(ip),
  });
  return { status: "invalid" };
}

/** Der neue Zähler, wenn die Antwort zum gespeicherten Passkey passt, sonst null. */
async function verifiedCounter(
  db: Queryable,
  stored: PasskeyRow,
  response: unknown,
  config: WebAuthnConfig,
): Promise<number | null> {
  try {
    const { verified, authenticationInfo } = await verifyAuthenticationResponse(
      {
        response: response as AuthenticationResponseJSON,
        expectedChallenge: (challenge) =>
          consumeChallenge(db, challenge, "anmeldung", null),
        expectedOrigin: config.origins,
        expectedRPID: config.rpId,
        credential: {
          id: stored.credential_id,
          publicKey: new Uint8Array(stored.public_key),
          counter: Number(stored.counter),
          transports: stored.transports,
        },
        requireUserVerification: true,
      },
    );
    return verified ? authenticationInfo.newCounter : null;
  } catch (error) {
    if (isDatabaseError(error)) throw error;
    return null;
  }
}

async function findPasskey(
  db: Queryable,
  credentialId: string,
): Promise<PasskeyRow | null> {
  const { rows } = await db.query<PasskeyRow>(
    `SELECT ${COLUMNS} FROM passkeys WHERE credential_id = $1`,
    [credentialId],
  );
  return rows[0] ?? null;
}

/** Merkt eine Abfrage vor und räumt dabei abgelaufene ab. */
async function storeChallenge(
  db: Queryable,
  challenge: string,
  purpose: Purpose,
  userId: string | null,
): Promise<void> {
  await db.query("DELETE FROM webauthn_challenges WHERE expires_at <= now()");
  await db.query(
    `INSERT INTO webauthn_challenges (challenge, purpose, user_id, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4))`,
    [challenge, purpose, userId, PASSKEY_CHALLENGE_TTL_MS / 1000],
  );
}

/** Löst eine vorgemerkte Abfrage ein: gilt einmal, nur rechtzeitig, nur für ihren Zweck. */
async function consumeChallenge(
  db: Queryable,
  challenge: string,
  purpose: Purpose,
  userId: string | null,
): Promise<boolean> {
  const { rows } = await db.query(
    `DELETE FROM webauthn_challenges
      WHERE challenge = $1 AND purpose = $2
        AND user_id IS NOT DISTINCT FROM $3::uuid AND expires_at > now()
      RETURNING challenge`,
    [challenge, purpose, userId],
  );
  return rows.length === 1;
}

/** Die WebAuthn-Nutzerkennung: die 16 Byte der Nutzer-ID, nichts Persönliches. */
function userHandle(userId: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(16);
  bytes.set(Buffer.from(userId.replaceAll("-", ""), "hex"));
  return bytes;
}

/** Fehler der Datenbank sollen nicht als „falscher Passkey“ verschwinden. */
const isDatabaseError = (error: unknown): boolean =>
  error instanceof Error && "severity" in error && "code" in error;

interface PasskeyRow {
  id: string;
  user_id: string;
  credential_id: string;
  public_key: Buffer;
  counter: string | number;
  transports: string[];
  name: string;
  created_at: Date;
  last_used_at: Date | null;
}

const COLUMNS =
  "id, user_id, credential_id, public_key, counter, transports, name, created_at, last_used_at";

const toPasskey = (row: PasskeyRow): Passkey => ({
  id: row.id,
  name: row.name,
  createdAt: new Date(row.created_at),
  lastUsedAt: row.last_used_at ? new Date(row.last_used_at) : null,
});
