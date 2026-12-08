import { Container } from "@mantine/core";
import { findResetLink } from "@/server/auth/password-reset";
import { getDb } from "@/server/db/pg";
import {
  resetPasskeyOptionsAction,
  resetPasswordAction,
  resetPasswordWithPasskeyAction,
} from "./actions";
import { PasswordResetForm } from "./PasswordResetForm";

/**
 * Öffentlich: die Seite hinter einem Rücksetzlink. Das Öffnen löst ihn nicht
 * ein (Virenscanner in Mailprogrammen rufen Links vorab auf), erst das
 * Absenden.
 */
export default async function PasswordResetPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const owner = await findResetLink(getDb(), token);
  return (
    <Container size="xs">
      <PasswordResetForm
        owner={
          owner
            ? {
                username: owner.username,
                firstName: owner.firstName,
                totp: owner.totp,
                passkey: owner.passkey,
              }
            : null
        }
        onReset={resetPasswordAction.bind(null, token)}
        onPasskeyOptions={resetPasskeyOptionsAction.bind(null, token)}
        onResetWithPasskey={resetPasswordWithPasskeyAction.bind(null, token)}
      />
    </Container>
  );
}
