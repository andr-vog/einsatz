"use client";

import { Badge, Center, Stack, Text, Title } from "@mantine/core";
import { useEffect } from "react";
import { LogoutButton } from "@/app/account/LogoutButton";
import { useScreenWakeLock } from "@/dashboard/useScreenWakeLock";
import { type DeviceKind, deviceKindLabel } from "./device-kinds";

/** So oft schaut ein wartendes Gerät nach, ob es zugeteilt wurde. */
export const LOOK_AGAIN_MS = 30_000;

const reloadPage = () => window.location.reload();

/** Wer das Gerät zuteilt und was es dann zeigt, je Art. */
const WHAT_HAPPENS: Record<DeviceKind, string> = {
  anzeige:
    "Die Führung teilt es in der Lageansicht unter „Einteilung“ zu. Dann erscheint hier von selbst das Dashboard;",
  uhs: "Die Führung teilt es in der Lageansicht unter „Einteilung“ einer UHS zu. Dann erscheint hier von selbst die Belegungstafel;",
  bereitstellungsraum:
    "Die Führung teilt es in der Lageansicht unter „Einteilung“ einem Bereitstellungsraum zu. Dann erscheint hier von selbst die Raumansicht;",
};

/**
 * Ein ortsfestes Gerät ohne Zuteilung (Spezifikation 24): sagt, welches
 * Gerät es ist und was zu tun ist, und lädt sich regelmäßig neu. Als Laden
 * der Seite hält das die Anmeldung am Leben, und sobald die Führung das Gerät
 * zuteilt, geht es von selbst los.
 */
export function DeviceWaiting({
  name,
  kind,
  logout,
  reload = reloadPage,
}: {
  name: string;
  kind: DeviceKind;
  logout: () => Promise<void>;
  /** Für Tests austauschbar. */
  reload?: () => void;
}) {
  useScreenWakeLock();
  useEffect(() => {
    const timer = setInterval(reload, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [reload]);

  return (
    <Center mih="100dvh" p="md">
      <Stack align="center" gap="md" maw={560}>
        <Title order={1} ta="center" style={{ overflowWrap: "anywhere" }}>
          {name}
        </Title>
        <Badge size="lg" color="gray" variant="light">
          {deviceKindLabel(kind)} · nicht zugeteilt
        </Badge>
        <Text size="lg" ta="center">
          Dieses Gerät ist gerade keinem Rahmeneinsatz zugeteilt.
        </Text>
        <Text c="dimmed" ta="center">
          {WHAT_HAPPENS[kind]} die Seite schaut alle 30 Sekunden nach.
        </Text>
        <LogoutButton action={logout} />
      </Stack>
    </Center>
  );
}
