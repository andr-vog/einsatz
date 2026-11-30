"use client";

import { Center, Stack, Text, Title } from "@mantine/core";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useWindowLink } from "./useWindowLink";

/**
 * Das Kartenfenster ohne Rahmeneinsatz (`/karte`, Manifest-Shortcut): wartet,
 * bis das Hauptfenster dieses Rechners einen Rahmeneinsatz zeigt, und wechselt
 * dann auf dessen Karte.
 */
export function MapWindowWaiting() {
  const router = useRouter();
  const { peer } = useWindowLink({ role: "map", frameOperationId: "" });
  const followed = peer.open ? peer.frameOperationId : null;
  useEffect(() => {
    if (followed) router.replace(`/rahmeneinsaetze/${followed}/karte`);
  }, [followed, router]);
  return (
    <Center h="100dvh" p="md">
      <Stack align="center" gap="xs" maw={420}>
        <Title order={3}>Kartenfenster</Title>
        <Text c="dimmed" ta="center">
          Wartet auf einen Rahmeneinsatz im Hauptfenster. Öffne dort einen
          Rahmeneinsatz; die Karte erscheint dann hier.
        </Text>
      </Stack>
    </Center>
  );
}
