import { hasTotp } from "@/server/auth/totp";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import type { Queryable } from "@/server/db/db";
import {
  stepUpOptionsAction,
  stepUpPasskeyAction,
  stepUpTotpAction,
} from "./actions";
import type { StepUpProps } from "./StepUp";

/**
 * Was der Schritt nach oben zum zweiten Faktor für dieses Konto anbietet:
 * Passkey, wenn der Server sie kann, den Code der Authenticator-App, wenn
 * das Konto eine hat.
 */
export async function stepUpProps(
  db: Queryable,
  userId: string,
): Promise<StepUpProps> {
  return {
    hasTotp: await hasTotp(db, userId),
    passkeys: webauthnConfig() !== null,
    onPasskeyOptions: stepUpOptionsAction,
    onPasskey: stepUpPasskeyAction,
    onTotp: stepUpTotpAction,
  };
}
