import { Container } from "@mantine/core";
import { redirect } from "next/navigation";
import {
  getCurrentUser,
  loginChallengeToken,
} from "@/server/auth/current-user";
import { findChallenge } from "@/server/auth/login-challenges";
import { getDb } from "@/server/db/pg";
import { secondFactorAction } from "./actions";
import { SecondFactorForm } from "./SecondFactorForm";

/** Zweiter Schritt der Anmeldung; ohne gültige Vor-Anmeldung zurück zum ersten. */
export default async function SecondFactorPage() {
  if (await getCurrentUser()) redirect("/rahmeneinsaetze");
  const token = await loginChallengeToken();
  if (!token || !(await findChallenge(getDb(), token, "zweiter-faktor"))) {
    redirect("/login");
  }
  return (
    <Container size="xs">
      <SecondFactorForm action={secondFactorAction} />
    </Container>
  );
}
