"use client";

import {
  Anchor,
  Badge,
  Center,
  Group,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { RunningFrameOperation } from "@/app/StartPage";
import { useWindowLink } from "@/map/useWindowLink";

/** So lange wartet das Fenster auf ein Hauptfenster, bevor es selbst wählt. */
export const WAIT_FOR_MAIN_MS = 1_500;

const dashboardOf = (id: string) => `/rahmeneinsaetze/${id}/dashboard`;

/**
 * Das Dashboard-Fenster ohne Rahmeneinsatz (`/dashboard`, Manifest-Shortcut):
 * folgt dem Hauptfenster dieses Rechners; ohne Hauptfenster (Fernseher,
 * Tablet) zeigt es den einzigen laufenden Rahmeneinsatz, bei mehreren eine
 * Auswahl (Spezifikation 23, Entscheidung 5).
 */
export function DashboardWaiting({
  running,
}: {
  running: RunningFrameOperation[];
}) {
  const router = useRouter();
  const { peer } = useWindowLink({ role: "dashboard", frameOperationId: "" });
  const followed = peer.open ? peer.frameOperationId : null;
  const active = running.filter((o) => o.status === "active");
  const onlyActive = active.length === 1 ? active[0].id : null;
  const [waited, setWaited] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), WAIT_FOR_MAIN_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (followed) router.replace(dashboardOf(followed));
    else if (waited && !peer.open && onlyActive) {
      router.replace(dashboardOf(onlyActive));
    }
  }, [followed, waited, peer.open, onlyActive, router]);

  return (
    <Center mih="100dvh" p="md">
      <Stack align="center" gap="sm" maw={480}>
        <Title order={2}>Dashboard</Title>
        <Text c="dimmed" ta="center">
          {peer.open
            ? "Das Hauptfenster zeigt gerade keinen Rahmeneinsatz. Sobald es einen öffnet, folgt das Dashboard."
            : running.length === 0
              ? "Es läuft gerade kein Rahmeneinsatz."
              : "Welchen Rahmeneinsatz soll das Dashboard zeigen?"}
        </Text>
        {!peer.open &&
          running.map((o) => (
            <Anchor key={o.id} component={Link} href={dashboardOf(o.id)}>
              <Group gap="xs">
                <span>{o.name}</span>
                {o.status === "planned" && (
                  <Badge variant="light">Vorbereitung</Badge>
                )}
                {o.exercise && (
                  <Badge variant="light" color="grape">
                    Übung
                  </Badge>
                )}
              </Group>
            </Anchor>
          ))}
      </Stack>
    </Center>
  );
}
