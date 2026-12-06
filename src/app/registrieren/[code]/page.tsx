import { Container } from "@mantine/core";
import { getCurrentUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { findHelfer } from "@/server/helfer/helfer";
import {
  frameOperationOfCode,
  registrationUnits,
} from "@/server/helfer/registration";
import { markPresentAction } from "../../h/actions";
import { registerAction } from "./actions";
import {
  RegistrationForm,
  type RegistrationFormProps,
} from "./RegistrationForm";

/**
 * Öffentlich: Hinter dem Registrierungs-QR eines Rahmeneinsatzes registriert
 * sich ein Helfer oder meldet sich als anwesend.
 */
export default async function RegistrationPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const db = getDb();
  const frameOperation = await frameOperationOfCode(db, code);
  const user = frameOperation ? await getCurrentUser() : null;
  let props: RegistrationFormProps;
  if (!frameOperation) {
    props = { mode: "invalid" };
  } else if (user && user.role !== "helfer") {
    props = { mode: "not-helfer", username: user.username };
  } else if (user) {
    props = {
      mode: "present",
      frameOperation: frameOperation.name,
      displayName:
        (await findHelfer(db, user.id))?.displayName ?? user.username,
      onPresent: markPresentAction.bind(null, code),
    };
  } else {
    props = {
      mode: "register",
      frameOperation: frameOperation.name,
      units: await registrationUnits(db),
      onRegister: registerAction.bind(null, code),
    };
  }
  return (
    <Container size="xs">
      <RegistrationForm {...props} />
    </Container>
  );
}
