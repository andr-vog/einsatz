"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { ActionResult } from "@/app/action-result";
import { requireRight } from "@/server/auth/current-user";
import type { AuthenticatedUser } from "@/server/auth/users";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import { getDb } from "@/server/db/pg";
import {
  createHelfer,
  importHelfer,
  setHelferActive,
  updateHelfer,
} from "@/server/helfer/helfer";
import { createInvitation, mailInvitation } from "@/server/helfer/invitations";
import { ValidationError } from "@/server/validation";

const HELFER_PATH = "/admin/helfer";

async function guarded<T extends object>(
  fn: (user: AuthenticatedUser) => Promise<T | undefined>,
): Promise<ActionResult & Partial<T>> {
  const user = await requireRight("helfer-verwalten");
  try {
    const result = await fn(user);
    revalidatePath(HELFER_PATH);
    return result ?? {};
  } catch (error) {
    if (error instanceof ValidationError) {
      return { error: error.message } as ActionResult & Partial<T>;
    }
    throw error;
  }
}

/** Legt einen Helfer vorab an, ohne Zugang. */
export async function createHelferAction(
  input: unknown,
): Promise<ActionResult & { username?: string }> {
  return guarded(async (user) => {
    const { username } = await createHelfer(getDb(), input, user.username);
    return { username };
  });
}

/** Legt eine Namensliste einer Gliederung an (eine Person je Zeile). */
export async function importHelferAction(input: unknown): Promise<
  ActionResult & {
    created?: string[];
    skipped?: string[];
    unreadable?: string[];
  }
> {
  return guarded((user) => importHelfer(getDb(), input, user.username));
}

export async function updateHelferAction(
  id: string,
  input: unknown,
): Promise<ActionResult> {
  return guarded(async (user) => {
    await updateHelfer(getDb(), id, input, user.username);
    return {};
  });
}

export async function setHelferActiveAction(
  id: string,
  active: boolean,
): Promise<ActionResult> {
  return guarded(async (user) => {
    await setHelferActive(getDb(), id, active, user.username);
    return {};
  });
}

/** Erzeugt einen Einladungslink; den Token gibt es nur in dieser Antwort. */
export async function createInvitationAction(
  id: string,
): Promise<ActionResult & { token?: string; expiresAt?: string }> {
  return guarded(async (user) => {
    const { token, expiresAt } = await createInvitation(
      getDb(),
      id,
      user.username,
    );
    return { token, expiresAt: expiresAt.toISOString() };
  });
}

/** Schickt die Einladung an die hinterlegte E-Mail-Adresse. */
export async function mailInvitationAction(id: string): Promise<ActionResult> {
  return guarded(async (user) => {
    await mailInvitation(getDb(), id, user.username, await publicOrigin());
    return {};
  });
}

/**
 * Wohin der Link in der E-Mail zeigt: die eingestellte Adresse der Anwendung
 * (wie für Passkeys), sonst die, über die die Führung gerade arbeitet.
 */
async function publicOrigin(): Promise<string> {
  const origin =
    webauthnConfig()?.origins[0] ?? (await headers()).get("origin");
  if (!origin) {
    throw new ValidationError(
      "Die Adresse der Anwendung ist unbekannt. Bitte den Link weitergeben.",
    );
  }
  return origin;
}
