import { generateSync } from "otplib";
import {
  createChallenge,
  deleteChallenge,
} from "@/server/auth/login-challenges";
import {
  confirmTotpEnrollment,
  pendingTotpEnrollment,
} from "@/server/auth/totp";
import type { Db } from "@/server/db/db";

/**
 * Richtet TOTP für einen Nutzer ein, wie die Pflicht-Einrichtung bei der
 * Anmeldung, bestätigt mit dem Code zum Zeitpunkt `when` (Standard: vor einer
 * Minute, damit der aktuelle Code danach noch gilt). Liefert das Geheimnis
 * und die Wiederherstellungscodes.
 */
export async function enableTotp(
  db: Db,
  userId: string,
  when: Date = new Date(Date.now() - 60_000),
): Promise<{ secret: string; recoveryCodes: string[] }> {
  const challenge = await createChallenge(db, userId, "einrichtung", when);
  const { secret } = await pendingTotpEnrollment(db, { challenge }, when);
  const result = await confirmTotpEnrollment(
    db,
    { challenge },
    generateSync({ secret, epoch: Math.floor(when.getTime() / 1000) }),
    when,
  );
  if (result.status !== "ok")
    throw new Error(`TOTP nicht an: ${result.status}`);
  await deleteChallenge(db, challenge);
  return { secret, recoveryCodes: result.recoveryCodes };
}
