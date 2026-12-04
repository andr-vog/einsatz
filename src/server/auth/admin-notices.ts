import type { Queryable } from "@/server/db/db";
import { listPasskeys } from "./passkeys";
import { type AuthenticatedUser, listUsers } from "./users";

/** Ein Konto, dessen Passwort-Anmeldung gerade gesperrt ist. */
export interface LockedAccount {
  username: string;
  lockedUntil: Date;
}

export interface AdminNotices {
  /** Konten mit Kontosperre nach Fehlversuchen, nach Nutzername. */
  locked: LockedAccount[];
  /**
   * Das eigene Konto hat keinen Passkey. Die Kontosperre gilt nur für die
   * Passwort-Anmeldung auf Geräten, auf denen das Konto noch nicht angemeldet
   * war; wer einen Nutzernamen kennt, kann sie von außen auslösen. Mit
   * Passkey kommt ein Admin auch auf einem neuen Gerät herein.
   */
  ownPasskeyMissing: boolean;
}

/** Was ein Admin auf der Startseite sehen soll; für andere Rollen `null`. */
export async function adminNotices(
  db: Queryable,
  user: AuthenticatedUser,
): Promise<AdminNotices | null> {
  if (user.role !== "admin") return null;
  const locked = (await listUsers(db)).flatMap((account) =>
    account.lockedUntil
      ? [{ username: account.username, lockedUntil: account.lockedUntil }]
      : [],
  );
  const ownPasskeyMissing = (await listPasskeys(db, user.id)).length === 0;
  return { locked, ownPasskeyMissing };
}
