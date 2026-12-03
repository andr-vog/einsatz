"use client";

import { Alert, Button, Container, Stack, Text, Title } from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import {
  INVALID_ROOM_CODE,
  ROOM_SIGNED_OUT,
} from "@/server/staging/room-devices";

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

/** Ein Gerät ohne (gültige) Anmeldung als Raumgerät. */
export function RoomSignedOut() {
  return <Notice title="Nicht angemeldet" text={ROOM_SIGNED_OUT} />;
}

/** Ein QR-Code, der nicht (mehr) gilt. */
export function RoomCodeInvalid() {
  return <Notice title="QR-Code ungültig" text={INVALID_ROOM_CODE} />;
}

/**
 * Die Anmeldung eines Raumgeräts: Erst der Knopf löst den Code ein, damit
 * Link-Vorschauen in Messengern ihn nicht verbrauchen.
 */
export function RoomSignIn({
  roomName,
  onSignIn,
}: {
  roomName: string;
  onSignIn: () => Promise<ActionResult>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Container size="xs" px="sm" py="xl">
      <Stack gap="md">
        <Title order={1} size="h3">
          {`Raumgerät für „${roomName}“`}
        </Title>
        <Text>
          Dieses Smartphone erfasst dann Fahrzeuge, die im Raum eintreffen oder
          ihn verlassen – und sieht sonst nichts vom Einsatz. Der QR-Code gilt
          nur für ein Gerät.
        </Text>
        <Alert color="gray" variant="light">
          Angemeldet bleibt es, bis die Führung die Raumgeräte abmeldet oder der
          Einsatz abgeschlossen ist.
        </Alert>
        <ErrorAlert error={error} onClose={() => setError(null)} />
        <Button
          size="lg"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const result = await onSignIn();
              if (result.error) setError(result.error);
            } finally {
              setBusy(false);
            }
          }}
        >
          Als Raumgerät anmelden
        </Button>
      </Stack>
    </Container>
  );
}
