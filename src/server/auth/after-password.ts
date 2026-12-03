import "server-only";
import { redirect } from "next/navigation";
import type { Db } from "@/server/db/db";
import { setLoginChallengeCookie, signInBrowser } from "./current-user";
import { createChallenge } from "./login-challenges";
import { hasTotp } from "./totp";
import { twoFactorRequired } from "./two-factor";
import type { AuthenticatedUser } from "./users";

/**
 * Der Weg der Anmeldung, sobald das (eigene) Passwort stimmt: mit TOTP erst
 * der zweite Faktor, ohne, aber mit Pflicht, erst seine Einrichtung, sonst
 * angemeldet. Endet immer mit einer Weiterleitung.
 */
export async function continueAfterPassword(
  db: Db,
  user: AuthenticatedUser,
  ip: string,
): Promise<never> {
  if (await hasTotp(db, user.id)) {
    await setLoginChallengeCookie(
      await createChallenge(db, user.id, "zweiter-faktor"),
      "zweiter-faktor",
    );
    redirect("/login/zweiter-faktor");
  }
  if (await twoFactorRequired(db, user.role)) {
    await setLoginChallengeCookie(
      await createChallenge(db, user.id, "einrichtung"),
      "einrichtung",
    );
    redirect("/login/2fa-einrichten");
  }
  await signInBrowser(user, ip, "Passwort");
  redirect("/");
}
