"use client";

import {
  Anchor,
  Card,
  Container,
  Group,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import Link from "next/link";
import { LogoutButton } from "@/app/account/LogoutButton";
import { formatBerlinShort } from "@/time/berlin-clock";

export interface MyServiceProps {
  /** „Vico Vogelgesang (STM)“. */
  displayName: string;
  username: string;
  /** Offene Rahmeneinsätze, in denen der Helfer anwesend ist. */
  present: { id: string; name: string; since: string }[];
  logout: () => Promise<void>;
}

/**
 * „Mein Dienst“ (Spezifikation 24): bewusst schlank. Bis die Führung einteilt,
 * sieht der Helfer nur, wo er anwesend ist.
 */
export function MyService({
  displayName,
  username,
  present,
  logout,
}: MyServiceProps) {
  return (
    <Container size="xs" py="lg">
      <Stack>
        <Group justify="space-between" align="flex-start">
          <Stack gap={0}>
            <Title order={2}>Mein Dienst</Title>
            <Text size="sm" c="dimmed">
              {displayName} · {username}
            </Text>
          </Stack>
          <LogoutButton action={logout} />
        </Group>
        {present.length === 0 ? (
          <Card withBorder>
            <Stack gap="xs">
              <Text fw={700}>Du bist gerade in keinem Dienst.</Text>
              <Text size="sm">
                Vor Ort zeigt die Führung einen Registrierungs-QR. Scanne ihn
                mit diesem Handy, dann bist du als anwesend gemeldet.
              </Text>
            </Stack>
          </Card>
        ) : (
          present.map((p) => (
            <Card withBorder key={p.id}>
              <Stack gap="xs">
                <Text fw={700}>{p.name}</Text>
                <Text size="sm">
                  Anwesend seit {formatBerlinShort(p.since)}. Die Führung teilt
                  dich ein; danach siehst du hier deine Aufgabe.
                </Text>
              </Stack>
            </Card>
          ))
        )}
        <Anchor component={Link} href="/account" size="sm">
          Konto: Passwort ändern, Passkey anlegen
        </Anchor>
      </Stack>
    </Container>
  );
}
