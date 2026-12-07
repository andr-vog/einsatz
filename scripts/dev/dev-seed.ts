import { generateSync } from "otplib";
import { FALLBACK_VIEW } from "@/map/view";
import {
  createAccount,
  resetPassword,
  setAccountActive,
  setRole,
} from "@/server/auth/account-admin";
import { lockedUntil, unlockAccountByName } from "@/server/auth/account-lock";
import {
  attemptLogin,
  completeLogin,
  verifySecondFactor,
} from "@/server/auth/login";
import {
  createChallenge,
  deleteChallenge,
  findConfirmedEnrollment,
} from "@/server/auth/login-challenges";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { LoginRateLimiter } from "@/server/auth/rate-limit";
import { deleteSession } from "@/server/auth/sessions";
import {
  confirmTotpEnrollment,
  hasTotp,
  pendingTotpEnrollment,
} from "@/server/auth/totp";
import { twoFactorRequired } from "@/server/auth/two-factor";
import {
  findUserByUsername,
  keepPasswordAsOwn,
  type Role,
  type User,
  updateUserPasswordHash,
} from "@/server/auth/users";
import type { Db, Queryable } from "@/server/db/db";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  type FrameOperation,
  listFrameOperations,
} from "@/server/frame-operations/frame-operations";
import { assign } from "@/server/helfer/assignments";
import { insertHelfer, setHelferActive } from "@/server/helfer/helfer";
import {
  closeIncident,
  createIncident,
  type Incident,
} from "@/server/incidents/incidents";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import { createVehicle } from "@/server/masterdata/vehicles";
import {
  assignVehicle,
  deployVehicle,
  listDeployableVehicles,
} from "@/server/vehicles/frame-operation-vehicles";

/**
 * Testkonten und Testdaten für Browser-Checks in der Entwicklung
 * (`npm run dev:seed`, `npm run dev:totp`). Alles läuft über die normalen
 * Server-Funktionen, damit System- und technisches Protokoll entstehen wie
 * im echten Betrieb; der zweite Faktor wird nicht umgangen, nur mit einem
 * festen Geheimnis eingerichtet. Nie in Produktion: {@link assertDevDatabase}.
 */

/** Nur für die lokale Entwicklung; `DEV_SEED_PASSWORD` überschreibt es. */
export const DEFAULT_DEV_PASSWORD = "dev-seed-passwort";
/** Base32, nur für die lokale Entwicklung; `DEV_SEED_TOTP_SECRET` überschreibt es. */
export const DEFAULT_DEV_TOTP_SECRET = "KVSGEZLOM5RGK5LOM5SGK5RNONSWKZBR";

export const DEV_FRAME_OPERATION_NAME = "Übung Dev";

export const DEV_ACCOUNTS = [
  { key: "admin", username: "admin@dev.local", role: "admin" },
  { key: "fuehrung", username: "fuehrung@dev.local", role: "fuehrung" },
] as const satisfies readonly { key: string; username: string; role: Role }[];

/**
 * Ein Helfer der Gliederung „OV Dev“ (Kürzel DEV), in „Übung Dev“ als
 * Führungsassistenz eingeteilt: arbeitet im ELW mit, wie früher die Rolle
 * Mitarbeit (Spezifikation 24).
 */
export const DEV_HELFER = {
  firstName: "Mia",
  lastName: "Mitarbeit",
  username: "DEVMiaMitarbeit",
  unit: { name: "OV Dev", kind: "ortsverein", abbreviation: "DEV" },
} as const;

export type DevAccountKey = (typeof DEV_ACCOUNTS)[number]["key"];

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** So meldet sich das Seed an: wie ein Browser auf demselben Rechner. */
const SEED_IP = "127.0.0.1";

/**
 * Bricht ab, wenn die Umgebung nach Produktion aussieht: bei
 * `NODE_ENV=production` oder wenn `DATABASE_URL` nicht auf localhost,
 * 127.0.0.1 oder ::1 zeigt (auch nicht per `host=`-Parameter umgelenkt).
 */
export function assertDevDatabase(
  env: Record<string, string | undefined>,
): void {
  if (env.NODE_ENV === "production") {
    throw new Error(
      "Abbruch: NODE_ENV=production. Testkonten und Testdaten gibt es nur in der lokalen Entwicklung.",
    );
  }
  const raw = env.DATABASE_URL ?? "";
  let url: URL | null = null;
  try {
    url = raw ? new URL(raw) : null;
  } catch {
    url = null;
  }
  const local =
    url !== null &&
    LOCAL_HOSTS.has(url.hostname.toLowerCase()) &&
    !url.searchParams.has("host") &&
    !url.searchParams.has("hostaddr");
  if (!local) {
    throw new Error(
      `Abbruch: DATABASE_URL zeigt nicht auf eine lokale Datenbank (${describeHost(url, raw)}). Testkonten und Testdaten werden nur auf localhost, 127.0.0.1 oder ::1 angelegt.`,
    );
  }
}

function describeHost(url: URL | null, raw: string): string {
  if (!raw) return "nicht gesetzt";
  if (!url) return "keine gültige URL";
  const redirected =
    url.searchParams.get("host") ?? url.searchParams.get("hostaddr");
  if (redirected) return `Host ${redirected}`;
  return url.hostname ? `Host ${url.hostname}` : "ohne Host";
}

/** Das Passwort und das TOTP-Geheimnis der Testkonten aus der Umgebung. */
export function devSeedConfig(env: Record<string, string | undefined>): {
  password: string;
  totpSecret: string;
} {
  const totpSecret = (
    env.DEV_SEED_TOTP_SECRET || DEFAULT_DEV_TOTP_SECRET
  ).toUpperCase();
  if (!/^[A-Z2-7]{16,}$/.test(totpSecret)) {
    throw new Error(
      "DEV_SEED_TOTP_SECRET muss Base32 sein (A–Z, 2–7), mindestens 16 Zeichen.",
    );
  }
  return {
    password: env.DEV_SEED_PASSWORD || DEFAULT_DEV_PASSWORD,
    totpSecret,
  };
}

const STEP_SECONDS = 30;

/**
 * Ein Code, den die Anmeldung jetzt annimmt: Sie nimmt den laufenden und den
 * nächsten Zeitschritt, aber jeden nur einmal und keinen älteren als den
 * zuletzt genutzten (`lastStep`). Ist auch der nächste schon verbraucht,
 * sagt `waitMs`, wie lange bis zum nächsten nutzbaren.
 */
export function usableTotpCode(
  secret: string,
  lastStep: number | null,
  now: Date = new Date(),
): { code: string; waitMs: 0 } | { code: null; waitMs: number } {
  const step = Math.floor(now.getTime() / 1000 / STEP_SECONDS);
  for (const candidate of [step, step + 1]) {
    if (lastStep === null || candidate > lastStep) {
      return {
        code: generateSync({ secret, epoch: candidate * STEP_SECONDS }),
        waitMs: 0,
      };
    }
  }
  return {
    code: null,
    waitMs: (lastStep ?? step) * STEP_SECONDS * 1000 - now.getTime() + 1,
  };
}

async function lastTotpStep(
  db: Queryable,
  userId: string,
): Promise<number | null> {
  const { rows } = await db.query<{ totp_last_step: string | null }>(
    "SELECT totp_last_step FROM users WHERE id = $1",
    [userId],
  );
  const step = rows[0]?.totp_last_step;
  return step === null || step === undefined ? null : Number(step);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Der Code, mit dem sich ein Testkonto jetzt anmelden kann; wartet, falls
 * der laufende und der nächste schon verbraucht sind.
 */
export async function devTotpCode(
  db: Queryable,
  account: DevAccountKey,
  totpSecret: string,
): Promise<string> {
  const { username } = devAccount(account);
  const user = await findUserByUsername(db, username);
  if (!user || !(await hasTotp(db, user.id))) {
    throw new Error(
      `Für „${username}“ ist kein TOTP eingerichtet; zuerst npm run dev:seed.`,
    );
  }
  for (;;) {
    const usable = usableTotpCode(totpSecret, await lastTotpStep(db, user.id));
    if (usable.code !== null) return usable.code;
    await sleep(usable.waitMs);
  }
}

export function devAccount(key: string): (typeof DEV_ACCOUNTS)[number] {
  const account = DEV_ACCOUNTS.find((a) => a.key === key);
  if (!account) {
    throw new Error(
      `Unbekanntes Testkonto „${key}“; möglich: ${DEV_ACCOUNTS.map((a) => a.key).join(", ")}.`,
    );
  }
  return account;
}

/**
 * Legt die Testkonten und den Rahmeneinsatz „Übung Dev“ an. Idempotent:
 * Vorhandene Konten werden auf Rolle, Passwort und Aktivität gebracht, ein
 * offener „Übung Dev“ bleibt, wie er ist. Liefert, was geschehen ist.
 */
export async function devSeed(
  db: Db,
  config: { password: string; totpSecret: string },
): Promise<string[]> {
  const report: string[] = [];
  const users = {} as Record<DevAccountKey, User>;
  let admin: User | null = null;
  for (const spec of DEV_ACCOUNTS) {
    const user = await ensureAccount(db, spec, config.password, admin, report);
    if (spec.role === "admin") admin = user;
    users[spec.key] = user;
  }
  const helfer = await ensureDevHelfer(
    db,
    config.password,
    users.admin.username,
    report,
  );
  for (const spec of DEV_ACCOUNTS) {
    await signInAndOut(db, spec.key, users[spec.key], config, report);
  }
  await signInAndOut(db, null, helfer, config, report);
  await ensureFrameOperation(db, users, helfer, report);
  return report;
}

/**
 * Legt {@link DEV_HELFER} samt Gliederung an oder bringt ihn auf Passwort und
 * Aktivität, wie {@link ensureAccount} die Testkonten.
 */
async function ensureDevHelfer(
  db: Db,
  password: string,
  actor: string,
  report: string[],
): Promise<User> {
  const { rows: units } = await db.query<{ id: string }>(
    "SELECT id FROM organizational_units WHERE abbreviation = $1",
    [DEV_HELFER.unit.abbreviation],
  );
  const unitId =
    units[0]?.id ??
    (await createOrganizationalUnit(db, { ...DEV_HELFER.unit }, actor)).id;
  const existing = await findUserByUsername(db, DEV_HELFER.username);
  if (!existing) {
    const passwordHash = await hashPassword(password);
    await db.transaction((tx) =>
      insertHelfer(
        tx,
        {
          firstName: DEV_HELFER.firstName,
          lastName: DEV_HELFER.lastName,
          organizationalUnitId: unitId,
          email: null,
        },
        { actor, passwordHash, logText: "für die Entwicklung angelegt" },
      ),
    );
    report.push(`Helfer ${DEV_HELFER.username} angelegt.`);
  } else {
    if (!existing.active) {
      await setHelferActive(db, existing.id, true, actor);
      report.push(`Helfer ${DEV_HELFER.username} reaktiviert.`);
    }
    if (!(await verifyPassword(password, existing.passwordHash))) {
      await updateUserPasswordHash(
        db,
        existing.id,
        await hashPassword(password),
        false,
      );
      report.push(`Passwort von ${DEV_HELFER.username} zurückgesetzt.`);
    }
  }
  const found = await findUserByUsername(db, DEV_HELFER.username);
  if (!found) throw new Error(`Helfer ${DEV_HELFER.username} fehlt.`);
  return found;
}

async function ensureAccount(
  db: Db,
  spec: (typeof DEV_ACCOUNTS)[number],
  password: string,
  admin: User | null,
  report: string[],
): Promise<User> {
  const actor = admin ?? { id: "", username: spec.username };
  const existing = await findUserByUsername(db, spec.username);
  if (!existing) {
    await createAccount(
      db,
      { username: spec.username, password, role: spec.role },
      admin?.username ?? null,
    );
    report.push(`Konto ${spec.username} angelegt.`);
  } else {
    if (!existing.active) {
      await setAccountActive(db, existing.id, true, actor);
      report.push(`Konto ${spec.username} reaktiviert.`);
    }
    if (existing.role !== spec.role) {
      await setRole(db, existing.id, spec.role, actor.username);
      report.push(`Rolle von ${spec.username} zurückgesetzt.`);
    }
    if (!(await verifyPassword(password, existing.passwordHash))) {
      await resetPassword(db, existing.id, password, actor.username);
      report.push(`Passwort von ${spec.username} zurückgesetzt.`);
    }
    if (await lockedUntil(db, spec.username)) {
      await unlockAccountByName(db, spec.username);
      report.push(`Sperre von ${spec.username} aufgehoben.`);
    }
  }
  const found = await findUserByUsername(db, spec.username);
  if (!found) throw new Error(`Konto ${spec.username} fehlt.`);
  // Das feste Test-Passwort gilt als gewählt; sonst verlangte die Login-Seite
  // bei jeder Anmeldung erst ein eigenes.
  if (found.passwordChangeRequired) await keepPasswordAsOwn(db, found.id);
  return { ...found, passwordChangeRequired: false };
}

/**
 * Meldet ein Testkonto an wie die Login-Seite, richtet dabei, wo Pflicht,
 * TOTP mit dem festen Geheimnis ein, und meldet es wieder ab.
 */
async function signInAndOut(
  db: Db,
  key: DevAccountKey | null,
  user: User,
  config: { password: string; totpSecret: string },
  report: string[],
): Promise<void> {
  const limiter = new LoginRateLimiter();
  const attempt = await attemptLogin(
    db,
    limiter,
    SEED_IP,
    user.username,
    config.password,
  );
  if (attempt.status !== "ok") {
    throw new Error(`Anmeldung von ${user.username} fehlgeschlagen.`);
  }
  let session: { token: string };
  if (key && (await hasTotp(db, user.id))) {
    const challenge = await createChallenge(db, user.id, "zweiter-faktor");
    const code = await devTotpCode(db, key, config.totpSecret);
    const result = await verifySecondFactor(
      db,
      limiter,
      challenge,
      code,
      SEED_IP,
    );
    if (result.status !== "ok") {
      throw new Error(
        `Der zweite Faktor von ${user.username} passt nicht zu DEV_SEED_TOTP_SECRET. Die Zwei-Faktor-Anmeldung des Kontos in der Nutzerverwaltung zurücksetzen und npm run dev:seed erneut ausführen.`,
      );
    }
    session = await completeLogin(db, attempt.user, SEED_IP, result.method);
  } else if (await twoFactorRequired(db, attempt.user.role)) {
    const challenge = await createChallenge(db, user.id, "einrichtung");
    await pendingTotpEnrollment(
      db,
      { challenge },
      new Date(),
      () => config.totpSecret,
    );
    const { code } = usableTotpCode(config.totpSecret, null);
    const result = await confirmTotpEnrollment(db, { challenge }, code ?? "");
    const confirmed = await findConfirmedEnrollment(db, challenge);
    if (result.status !== "ok" || !confirmed) {
      throw new Error(`TOTP für ${user.username} nicht eingerichtet.`);
    }
    await deleteChallenge(db, challenge);
    session = await completeLogin(
      db,
      attempt.user,
      SEED_IP,
      "Passwort und TOTP",
    );
    report.push(`TOTP für ${user.username} eingerichtet.`);
  } else {
    session = await completeLogin(db, attempt.user, SEED_IP, "Passwort");
  }
  await deleteSession(db, session.token);
}

const SITE_OFFSETS = [
  { lat: 0.004, lng: -0.006 },
  { lat: -0.003, lng: 0.005 },
  { lat: 0.006, lng: 0.007 },
];

async function ensureFrameOperation(
  db: Db,
  users: Record<DevAccountKey, User>,
  helfer: User,
  report: string[],
): Promise<void> {
  const actor = users.fuehrung.username;
  let operation: FrameOperation | undefined = (
    await listFrameOperations(db)
  ).find((o) => o.name === DEV_FRAME_OPERATION_NAME && o.status === "active");
  if (operation) {
    report.push(
      `Rahmeneinsatz „${DEV_FRAME_OPERATION_NAME}“ besteht schon, bleibt unverändert.`,
    );
  } else {
    operation = await createFrameOperation(db, {
      name: DEV_FRAME_OPERATION_NAME,
      description: "Testdaten für die Entwicklung (npm run dev:seed)",
    });
    const vehicles = await deployThreeVehicles(db, operation.id, users);
    const center = operation.defaultView ?? FALLBACK_VIEW;
    const incidents: Incident[] = [];
    for (const [i, title] of [
      "Gestürzte Person",
      "Kreislaufprobleme",
      "Schnittwunde",
    ].entries()) {
      incidents.push(
        await createIncident(db, {
          frameOperationId: operation.id,
          title,
          site: {
            lat: center.lat + SITE_OFFSETS[i].lat,
            lng: center.lng + SITE_OFFSETS[i].lng,
          },
          actor,
        }),
      );
    }
    await assignVehicle(db, {
      id: vehicles[0],
      incidentId: incidents[1].id,
      actor,
    });
    await closeIncident(db, { id: incidents[2].id, actor });
    report.push(
      `Rahmeneinsatz „${DEV_FRAME_OPERATION_NAME}“ mit 3 Fahrzeugen und 3 Einsätzen (unerledigt, laufend, abgeschlossen) angelegt.`,
    );
  }
  const { rows: assigned } = await db.query(
    `SELECT 1 FROM assignments
      WHERE frame_operation_id = $1 AND user_id = $2 AND ended_at IS NULL`,
    [operation.id, helfer.id],
  );
  if (assigned.length === 0) {
    await assign(
      db,
      operation.id,
      {
        userId: helfer.id,
        target: { place: "fuehrung" },
        function: "fuehrungsassistenz",
      },
      actor,
    );
    report.push(
      `${DEV_HELFER.username} in „${DEV_FRAME_OPERATION_NAME}“ als Führungsassistenz eingeteilt.`,
    );
  }
}

const DEV_VEHICLES = [
  { callSign: "Dev RTW 1", vehicleType: "RTW" },
  { callSign: "Dev KTW 1", vehicleType: "KTW" },
  { callSign: "Dev NEF 1", vehicleType: "NEF" },
] as const;

/**
 * Setzt drei aktive Fahrzeuge der Stammdaten ein; fehlen welche, legt sie
 * der Admin vorher in den Stammdaten an. Liefert die IDs der eingesetzten.
 */
async function deployThreeVehicles(
  db: Db,
  frameOperationId: string,
  users: Record<DevAccountKey, User>,
): Promise<string[]> {
  let deployable = await listDeployableVehicles(db, frameOperationId);
  const taken = new Set(deployable.map((v) => v.callSign.toLowerCase()));
  for (const spec of DEV_VEHICLES) {
    if (deployable.length >= 3) break;
    if (taken.has(spec.callSign.toLowerCase())) continue;
    await createVehicle(
      db,
      {
        ...spec,
        organizationalUnitId: null,
        defaultCrew: { leaders: 0, subLeaders: 1, crew: 1 },
        composition: null,
        traccarDevice: null,
      },
      users.admin.username,
    );
    deployable = await listDeployableVehicles(db, frameOperationId);
  }
  const ids: string[] = [];
  for (const vehicle of deployable.slice(0, 3)) {
    const deployed = await deployVehicle(db, {
      frameOperationId,
      vehicleId: vehicle.id,
      actor: users.fuehrung.username,
    });
    ids.push(deployed.id);
  }
  return ids;
}
