"use client";

import {
  Badge,
  Button,
  Card,
  Container,
  Group,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import Link from "next/link";
import { ExerciseBadge } from "@/frame-operations/ExerciseBadge";
import type { MobileFrameOperation } from "@/server/mobile/mobile-view";
import { formatBerlinShort } from "@/time/berlin-clock";

const openIncidentsText = (count: number) =>
  count === 1 ? "1 offener Einsatz" : `${count} offene Einsätze`;

/** Die Startseite der Mobilansicht: laufende und kürzlich abgeschlossene Rahmeneinsätze. */
export function MobileFrameOperationList({
  username,
  frameOperations,
  logout,
}: {
  username: string;
  frameOperations: MobileFrameOperation[];
  logout: () => Promise<void>;
}) {
  return (
    <Container size="xs" px="sm" py="md">
      <Stack gap="md">
        <Title order={1} size="h2">
          Laufende Einsätze
        </Title>
        {frameOperations.length === 0 && (
          <Text size="lg">Zurzeit läuft kein Einsatz.</Text>
        )}
        {frameOperations.map((op) => (
          <Card
            key={op.id}
            component={Link}
            href={`/m/${op.id}`}
            withBorder
            padding="md"
            radius="md"
            shadow="xs"
          >
            <Stack gap={4}>
              <Group justify="space-between" wrap="nowrap" align="flex-start">
                <Text size="xl" fw={700} c="dark.9">
                  {op.name}
                </Text>
                <ExerciseBadge exercise={op.exercise} />
                {op.closedAt && (
                  <Badge color="gray" size="lg" variant="filled">
                    Abgeschlossen
                  </Badge>
                )}
              </Group>
              <Text size="lg" c="dark.7">
                {op.closedAt
                  ? `abgeschlossen ${formatBerlinShort(op.closedAt)}`
                  : `seit ${formatBerlinShort(op.startedAt)}`}
              </Text>
              {!op.closedAt && (
                <Text size="lg" fw={600} c="dark.9">
                  {openIncidentsText(op.openIncidents)}
                </Text>
              )}
            </Stack>
          </Card>
        ))}
        <Text size="sm" c="dark.6">
          Angemeldet als {username}. Nach 12 Stunden ist eine neue Anmeldung
          nötig.
        </Text>
        <form action={logout}>
          <Button type="submit" variant="default" size="lg" fullWidth>
            Abmelden
          </Button>
        </form>
      </Stack>
    </Container>
  );
}
