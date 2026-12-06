import { Container } from "@mantine/core";
import { redirect } from "next/navigation";
import { ClearOfflineData } from "@/offline/ClearOfflineData";
import { getCurrentUser } from "@/server/auth/current-user";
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
  searchParams?: Promise<{ abgemeldet?: string | string[] }>;
} = {}) {
  if (await getCurrentUser()) redirect("/");
  // Nach dem Abmelden: Offline-Daten des Geräts löschen (Offline-Modus).
  const loggedOut = (await searchParams)?.abgemeldet !== undefined;
  return (
    <Container size="xs">
      {loggedOut && <ClearOfflineData />}
      <LoginForm
        action={loginAction}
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
