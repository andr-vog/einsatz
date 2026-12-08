import { Container } from "@mantine/core";
import { redirect } from "next/navigation";
import { ClearOfflineData } from "@/offline/ClearOfflineData";
import { getCurrentUser } from "@/server/auth/current-user";
import { passwordResetAvailable } from "@/server/auth/password-reset";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import {
  loginAction,
  passkeyLoginAction,
  passkeyLoginOptionsAction,
} from "./actions";
import { LoginForm } from "./LoginForm";
import { PasskeyLoginButton } from "./PasskeyLoginButton";

// Impressum/Datenschutz liefert der globale AppFooter (Login ist keine
// Vollbild-Kartenseite); daher hier keine eigene Fußzeile mehr.
export default async function LoginPage({
  searchParams,
}: {
  searchParams?: Promise<{
    abgemeldet?: string | string[];
    "passwort-geaendert"?: string | string[];
  }>;
} = {}) {
  if (await getCurrentUser()) redirect("/");
  // Nach dem Abmelden: Offline-Daten des Geräts löschen (Offline-Modus).
  const query = await searchParams;
  const loggedOut = query?.abgemeldet !== undefined;
  return (
    <Container size="xs">
      {loggedOut && <ClearOfflineData />}
      <LoginForm
        action={loginAction}
        forgotPassword={passwordResetAvailable()}
        passwordChanged={query?.["passwort-geaendert"] !== undefined}
        passkeyLogin={
          webauthnConfig() && (
            <PasskeyLoginButton
              onOptions={passkeyLoginOptionsAction}
              onLogin={passkeyLoginAction}
            />
          )
        }
      />
    </Container>
  );
}
