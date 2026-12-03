import {
  addPasskey,
  type Passkey,
  passkeyRegistrationOptions,
} from "@/server/auth/passkeys";
import type { WebAuthnConfig } from "@/server/auth/webauthn-config";
import type { Db } from "@/server/db/db";
import { SoftAuthenticator } from "./soft-authenticator";

export const TEST_WEBAUTHN: WebAuthnConfig = {
  rpId: "localhost",
  rpName: "Einsatz (Test)",
  origins: ["http://localhost:3000"],
};

/** Legt für `user` einen Passkey an, wie es die Kontoseite täte. */
export async function enrollPasskey(
  db: Db,
  user: { id: string; username: string },
  name = "iPhone",
): Promise<Passkey> {
  const options = await passkeyRegistrationOptions(db, user, TEST_WEBAUTHN);
  return addPasskey(
    db,
    user,
    name,
    new SoftAuthenticator().register(options),
    TEST_WEBAUTHN,
  );
}
