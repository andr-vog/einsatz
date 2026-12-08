import { Container } from "@mantine/core";
import { passwordResetAvailable } from "@/server/auth/password-reset";
import { requestPasswordResetAction } from "./actions";
import { ForgotPasswordForm } from "./ForgotPasswordForm";

/** Öffentlich: „Passwort vergessen“ fordert einen Rücksetzlink an. */
export default function ForgotPasswordPage() {
  return (
    <Container size="xs">
      <ForgotPasswordForm
        available={passwordResetAvailable()}
        onRequest={requestPasswordResetAction}
      />
    </Container>
  );
}
