"use client";

import { Container, Stack, Text, Title } from "@mantine/core";
import { ROOM_SIGNED_OUT } from "@/server/staging/room-devices";

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <Container size="xs" px="sm" py="xl">
      <Stack gap="sm">
        <Title order={1} size="h3">
          {title}
        </Title>
        <Text>{text}</Text>
      </Stack>
    </Container>
  );
}

/** Ein Gerät ohne Zuteilung als BR-Tablet. */
export function RoomSignedOut() {
  return <Notice title="Kein Zugang" text={ROOM_SIGNED_OUT} />;
}
