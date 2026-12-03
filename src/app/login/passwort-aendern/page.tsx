import { Container } from "@mantine/core";
import { redirect } from "next/navigation";
import {
  getCurrentUser,
  loginChallengeToken,
} from "@/server/auth/current-user";
import { findChallenge } from "@/server/auth/login-challenges";
import { MIN_PASSWORD_LENGTH } from "@/server/auth/password";
import { getDb } from "@/server/db/pg";
import { replaceStartPasswordAction } from "./actions";
import { StartPasswordForm } from "./StartPasswordForm";

/**
 * Erste Anmeldung mit einem Start-Passwort: erst ein eigenes setzen, dann
 * weiter; ohne gültige Vor-Anmeldung zurück zur Anmeldung.
 */
export default async function StartPasswordPage() {
  if (await getCurrentUser()) redirect("/");
  const token = await loginChallengeToken();
  if (!token || !(await findChallenge(getDb(), token, "passwort-aendern"))) {
    redirect("/login");
  }
  return (
    <Container size="xs">
      <StartPasswordForm
        action={replaceStartPasswordAction}
        minLength={MIN_PASSWORD_LENGTH}
      />
    </Container>
  );
}
