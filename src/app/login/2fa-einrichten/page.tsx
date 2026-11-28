import { Container } from "@mantine/core";
import { redirect } from "next/navigation";
import {
  getCurrentUser,
  loginChallengeToken,
} from "@/server/auth/current-user";
import { findChallenge } from "@/server/auth/login-challenges";
import { pendingTotpEnrollment } from "@/server/auth/totp";
import { getDb } from "@/server/db/pg";
import { confirmEnrollmentAction } from "./actions";
import { EnrollmentForm } from "./EnrollmentForm";

/**
 * Pflicht-Einrichtung von TOTP bei der Anmeldung (Admin, Führung oder
 * „2FA für alle“); ohne gültige Vor-Anmeldung zurück zur Anmeldung.
 */
export default async function EnrollmentPage() {
  if (await getCurrentUser()) redirect("/operations");
  const db = getDb();
  const token = await loginChallengeToken();
  const challenge = token
    ? await findChallenge(db, token, "einrichtung")
    : null;
  if (!challenge) redirect("/login");
  const { uri, secret } = await pendingTotpEnrollment(db, challenge.userId);
  return (
    <Container size="xs">
      <EnrollmentForm
        action={confirmEnrollmentAction}
        uri={uri}
        secret={secret}
      />
    </Container>
  );
}
