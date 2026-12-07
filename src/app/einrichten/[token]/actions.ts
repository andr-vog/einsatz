"use server";

import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/app/action-result";
import { signInBrowser } from "@/server/auth/current-user";
import {
  completeSetupLink,
  SETUP_LINK_INVALID,
  setupLinkRegistrationOptions,
} from "@/server/auth/passkey-setup-links";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import { getDb } from "@/server/db/pg";
import { clientIp } from "@/server/http/client-ip";
import { ValidationError } from "@/server/validation";

const PASSKEYS_OFF = "Passkeys sind auf diesem Server nicht eingerichtet.";

/** Die Abfrage für das Handy, solange der Einrichtungslink gilt. */
export async function setupOptionsAction(
  token: unknown,
): Promise<
  ActionResult & { options?: PublicKeyCredentialCreationOptionsJSON }
> {
  const config = webauthnConfig();
  if (!config) return { error: PASSKEYS_OFF };
  try {
    return {
      options: await setupLinkRegistrationOptions(getDb(), token, config),
    };
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

/**
 * Speichert den Passkey, löst damit den Einrichtungslink ein und meldet
 * dieses Gerät gleich an.
 */
export async function completeSetupAction(
  token: unknown,
  name: unknown,
  response: unknown,
): Promise<ActionResult> {
  const config = webauthnConfig();
  if (!config) return { error: PASSKEYS_OFF };
  if (typeof token !== "string") return { error: SETUP_LINK_INVALID };
  let user: { id: string; username: string };
  try {
    user = await completeSetupLink(getDb(), token, name, response, config);
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  const ip = clientIp(await headers());
  await signInBrowser(user, ip, "Passkey über Einrichtungslink");
  // Die Startseite schickt jede Rolle weiter: Einsatzleiter mobil zur
  // Mobilansicht, ein Funktionskonto auf seine Gerät-Startseite.
  redirect("/");
}
