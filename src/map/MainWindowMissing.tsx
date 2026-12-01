"use client";

import { Button, Overlay, Paper, Stack, Text, Title } from "@mantine/core";

/**
 * Deckt das Kartenfenster ab, wenn es kein Hauptfenster (mehr) hat: Es steht
 * nicht allein (Spezifikation 17). Kommt ein Hauptfenster, verschwindet die
 * Abdeckung von selbst.
 */
export function MainWindowMissing() {
  return (
    <Overlay
      fixed
      center
      zIndex={400}
      backgroundOpacity={0.6}
      role="dialog"
      aria-label="Kein Hauptfenster"
    >
      <Paper p="lg" shadow="md" maw={420}>
        <Stack gap="sm">
          <Title order={3}>Kein Hauptfenster</Title>
          <Text>
            Das Kartenfenster gehört zu einem Hauptfenster auf diesem Rechner.
            Öffne die Lageansicht im Hauptfenster, dann erscheint die Karte hier
            wieder, oder schließe dieses Fenster.
          </Text>
          <Button onClick={() => window.close()}>Fenster schließen</Button>
        </Stack>
      </Paper>
    </Overlay>
  );
}
