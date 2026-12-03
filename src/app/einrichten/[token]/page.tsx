import { Container } from "@mantine/core";
import { findSetupLink } from "@/server/auth/passkey-setup-links";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import { getDb } from "@/server/db/pg";
import { completeSetupAction, setupOptionsAction } from "./actions";
import { PasskeySetupForm } from "./PasskeySetupForm";

/** Öffentlich: Wer den Link hat, darf den ersten Passkey anlegen. */
export default async function PasskeySetupPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const config = webauthnConfig();
  const owner = config ? await findSetupLink(getDb(), token) : null;
  return (
    <Container size="xs">
      <PasskeySetupForm
        username={owner?.username ?? null}
        available={config !== null}
        onStart={setupOptionsAction.bind(null, token)}
        onComplete={completeSetupAction.bind(null, token)}
      />
    </Container>
  );
}
