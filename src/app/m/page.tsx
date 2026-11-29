import { Button, Container, Stack, Text, Title } from "@mantine/core";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/current-user";
import { logoutAction } from "../account/actions";

/**
 * Platzhalter für die Mobilansicht der Rolle Einsatzleiter mobil (Backlog 05).
 * Alle anderen Rollen gehören in die volle Anwendung.
 */
export default async function MobilePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "einsatzleiter_mobil") redirect("/rahmeneinsaetze");
  return (
    <Container size="xs" py="xl">
      <Stack>
        <Title order={2}>Mobilansicht</Title>
        <Text>
          Angemeldet als {user.username}. Die Mobilansicht für Einsatzleiter
          folgt; bis dahin gibt es hier nichts zu sehen.
        </Text>
        <form action={logoutAction}>
          <Button type="submit" variant="light">
            Abmelden
          </Button>
        </form>
      </Stack>
    </Container>
  );
}
