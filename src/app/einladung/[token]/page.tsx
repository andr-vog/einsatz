import { Container } from "@mantine/core";
import { getDb } from "@/server/db/pg";
import { findInvitation } from "@/server/helfer/invitations";
import { redeemInvitationAction } from "./actions";
import { InvitationForm } from "./InvitationForm";

/** Öffentlich: Wer die Einladung hat, setzt das Passwort des Helfers. */
export default async function InvitationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const owner = await findInvitation(getDb(), token);
  return (
    <Container size="xs">
      <InvitationForm
        owner={
          owner
            ? { firstName: owner.firstName, username: owner.username }
            : null
        }
        onRedeem={redeemInvitationAction.bind(null, token)}
      />
    </Container>
  );
}
