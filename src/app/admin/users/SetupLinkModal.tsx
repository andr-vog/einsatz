"use client";

import { Button, Code, Group, Modal, Stack, Text } from "@mantine/core";
import QRCode from "react-qr-code";
import { useClipboardCopy } from "@/map/useClipboardCopy";
import { formatBerlinShort } from "@/time/berlin-clock";

/** Die Adresse hinter einem Einrichtungslink, auf diesem Server. */
export const setupUrl = (token: string) =>
  `${typeof window !== "undefined" ? window.location.origin : ""}/einrichten/${token}`;

/**
 * Zeigt einen frisch erzeugten Einrichtungslink als Adresse und QR-Code. Den
 * Token gibt es nur jetzt; nach dem Schließen hilft nur ein neuer Link.
 */
export function SetupLinkModal({
  username,
  device = false,
  link,
  onClose,
}: {
  username: string;
  /** Für ein Funktionskonto: Der Link wird auf dem Gerät selbst geöffnet. */
  device?: boolean;
  link: { token: string; expiresAt: string } | null;
  onClose: () => void;
}) {
  const { status, copy } = useClipboardCopy();
  const url = link ? setupUrl(link.token) : "";
  return (
    <Modal
      opened={link !== null}
      onClose={onClose}
      title={`Einrichtungslink für ${username}`}
      centered
    >
      {link && (
        <Stack>
          {device ? (
            <Text size="sm">
              Auf dem Gerät {username} selbst öffnen: am Tablet über den
              QR-Code, am Fernseher oder Rechner die Adresse eingeben oder
              hinüberschicken. Dort bekommt das Gerät seinen Passkey und ist
              danach angemeldet. Der Link gilt einmal, bis{" "}
              {formatBerlinShort(link.expiresAt)}, und ist nur jetzt zu sehen.
            </Text>
          ) : (
            <Text size="sm">
              Mit dem Handy von {username} öffnen, etwa über den QR-Code. Dort
              legt {username} den Passkey an und ist danach angemeldet. Der Link
              gilt einmal, bis {formatBerlinShort(link.expiresAt)}, und ist nur
              jetzt zu sehen.
            </Text>
          )}
          <Group
            justify="center"
            role="img"
            aria-label="QR-Code Einrichtungslink"
          >
            <QRCode value={url} size={200} />
          </Group>
          <Code
            block
            style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}
          >
            {url}
          </Code>
          <Group justify="space-between">
            <Button variant="default" onClick={() => copy(url)}>
              {status === "copied" ? "Kopiert" : "Adresse kopieren"}
            </Button>
            <Button onClick={onClose}>Fertig</Button>
          </Group>
          {status === "failed" && (
            <Text size="xs" c="red">
              Kopieren ging nicht; die Adresse oben bitte von Hand markieren.
            </Text>
          )}
        </Stack>
      )}
    </Modal>
  );
}
