"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { ActionResult } from "@/app/action-result";
import {
  createAccount,
  deleteAccount,
  removePasskeyOf,
  resetPassword,
  setAccountActive,
  setRole,
} from "@/server/auth/account-admin";
import {
  notifyEmailChanged,
  setAccountEmail,
} from "@/server/auth/account-email";
import { unlockAccount } from "@/server/auth/account-lock";
import { requireAdmin } from "@/server/auth/current-user";
import {
  createSetupLink,
  revokeSetupLink,
} from "@/server/auth/passkey-setup-links";
import { notifyPasswordChanged } from "@/server/auth/password-reset";
import { resetTwoFactor } from "@/server/auth/totp";
import type { AuthenticatedUser, Role } from "@/server/auth/users";
import { getDb } from "@/server/db/pg";
import { convertToHelfer } from "@/server/helfer/helfer";
import { ValidationError } from "@/server/validation";

const ADMIN_USERS_PATH = "/admin/users";

async function guarded(
  fn: (admin: AuthenticatedUser) => Promise<unknown>,
): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    await fn(admin);
    revalidatePath(ADMIN_USERS_PATH);
    return {};
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

export async function createAccountAction(
  username: string,
  password: string,
  role: Role,
  deviceKind?: string,
): Promise<ActionResult> {
  return guarded((admin) =>
    createAccount(
      getDb(),
      { username, password, role, deviceKind },
      admin.username,
    ),
  );
}

/**
 * Ändert die Rolle eines anderen Kontos. Die eigene nicht: Wer eine fremde
 * Admin-Sitzung übernommen hat, soll sich nicht selbst unbemerkt umstellen,
 * und ein Admin sperrt sich so nicht versehentlich aus.
 */
export async function setRoleAction(
  id: string,
  role: Role,
): Promise<ActionResult> {
  return guarded((admin) => {
    if (id === admin.id) {
      throw new ValidationError(
        "Die eigene Rolle lässt sich nicht ändern; das macht ein anderer Admin.",
      );
    }
    return setRole(getDb(), id, role, admin.username);
  });
}

/**
 * Setzt das Passwort eines anderen Kontos zurück. Das eigene ändert ein Admin
 * auf der Kontoseite, mit dem aktuellen Passwort.
 */
export async function resetPasswordAction(
  id: string,
  password: string,
): Promise<ActionResult> {
  return guarded(async (admin) => {
    if (id === admin.id) {
      throw new ValidationError(
        "Das eigene Passwort lässt sich hier nicht zurücksetzen; bitte auf der Kontoseite ändern.",
      );
    }
    await resetPassword(getDb(), id, password, admin.username);
    after(() => notifyPasswordChanged(getDb(), id));
  });
}

/**
 * Setzt die E-Mail-Adresse eines Admin- oder Führungskontos (Spezifikation
 * 26); leer entfernt sie. Die bisherige Adresse bekommt einen Hinweis.
 */
export async function setEmailAction(
  id: string,
  email: string,
): Promise<ActionResult> {
  return guarded(async (admin) => {
    const change = await setAccountEmail(getDb(), id, email, admin.username);
    if (change) after(() => notifyEmailChanged(change));
  });
}

export async function setAccountActiveAction(
  id: string,
  active: boolean,
): Promise<ActionResult> {
  return guarded((admin) => setAccountActive(getDb(), id, active, admin));
}

/**
 * Löscht ein deaktiviertes Konto. Der Name bleibt in ETB und Protokollen und
 * ist danach für neue Konten gesperrt.
 */
export async function deleteAccountAction(id: string): Promise<ActionResult> {
  return guarded((admin) => deleteAccount(getDb(), id, admin));
}

export async function unlockAccountAction(id: string): Promise<ActionResult> {
  return guarded((admin) => unlockAccount(getDb(), id, admin));
}

export async function resetTwoFactorAction(id: string): Promise<ActionResult> {
  return guarded((admin) => resetTwoFactor(getDb(), id, admin));
}

/** Entfernt einen Passkey eines Kontos, etwa nach Verlust des Geräts. */
export async function removePasskeyAction(
  userId: string,
  passkeyId: string,
): Promise<ActionResult> {
  return guarded((admin) =>
    removePasskeyOf(getDb(), userId, passkeyId, admin.username),
  );
}

/**
 * Erzeugt einen Einrichtungslink für ein Funktionskonto. Den Token gibt es
 * nur in dieser Antwort; die Seite baut daraus Link und QR-Code.
 */
export async function createSetupLinkAction(
  id: string,
): Promise<ActionResult & { token?: string; expiresAt?: string }> {
  const admin = await requireAdmin();
  try {
    const { token, expiresAt } = await createSetupLink(
      getDb(),
      id,
      admin.username,
    );
    revalidatePath(ADMIN_USERS_PATH);
    return { token, expiresAt: expiresAt.toISOString() };
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

/** Widerruft den offenen Einrichtungslink eines Kontos. */
export async function revokeSetupLinkAction(id: string): Promise<ActionResult> {
  return guarded((admin) => revokeSetupLink(getDb(), id, admin.username));
}

/**
 * Wandelt ein Konto mit alter Rolle (Mitarbeit, Einsatzleiter mobil) in einen
 * Helfer um (Spezifikation 24).
 */
export async function convertToHelferAction(
  id: string,
  input: unknown,
): Promise<ActionResult> {
  return guarded((admin) =>
    convertToHelfer(getDb(), id, input, admin.username),
  );
}
