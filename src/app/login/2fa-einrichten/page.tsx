import { Container } from "@mantine/core";
import { redirect } from "next/navigation";
import {
  getCurrentUser,
  loginChallengeToken,
} from "@/server/auth/current-user";
import {
  findChallenge,
  findConfirmedEnrollment,
} from "@/server/auth/login-challenges";
import { hasTotp, pendingTotpEnrollment } from "@/server/auth/totp";
import { getDb } from "@/server/db/pg";
import { confirmEnrollmentAction, finishEnrollmentAction } from "./actions";
import { EnrollmentDone, EnrollmentForm } from "./EnrollmentForm";

/**
 * Pflicht-Einrichtung von TOTP bei der Anmeldung (Admin, Führung oder
 * „2FA für alle“); ohne gültige Vor-Anmeldung zurück zur Anmeldung.
 */
export default async function EnrollmentPage() {
  if (await getCurrentUser()) redirect("/rahmeneinsaetze");
  const db = getDb();
  const token = await loginChallengeToken();
  if (!token) redirect("/login");
  // Schon bestätigt (etwa neu geladen, bevor „weiter“ gedrückt war): kein
  // neues Geheimnis, nur noch der Weg weiter.
  if (await findConfirmedEnrollment(db, token)) {
    return (
      <Container size="xs">
        <EnrollmentDone onContinue={finishEnrollmentAction} />
      </Container>
    );
  }
  const challenge = await findChallenge(db, token, "einrichtung");
  // Hat unterdessen eine andere Anmeldung TOTP eingerichtet, gilt diese
  // Vor-Anmeldung nicht mehr: Die Anmeldung beginnt neu, mit zweitem Faktor.
  if (!challenge || (await hasTotp(db, challenge.userId))) redirect("/login");
  const { uri, secret } = await pendingTotpEnrollment(db, { challenge: token });
  return (
    <Container size="xs">
      <EnrollmentForm
        action={confirmEnrollmentAction}
        uri={uri}
        secret={secret}
        onContinue={finishEnrollmentAction}
      />
    </Container>
  );
}
