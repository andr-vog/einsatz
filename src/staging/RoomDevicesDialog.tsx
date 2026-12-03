"use client";

import { Box, Button, Group, Modal, Stack, Text } from "@mantine/core";
import { useState } from "react";
import QRCode from "react-qr-code";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { ErrorAlert } from "@/app/ErrorAlert";
import { berlinTimeOfDay } from "@/strength/strength";

/** Ein angemeldetes Raumgerät, Zeiten als ISO-Text. */
export interface RoomDeviceItem {
  number: number;
  signedInAt: string;
  lastUsedAt: string;
}

/** Was das Erzeugen eines QR-Codes liefert. */
export type RoomCodeResult = ActionResult & {
  code?: string;
  expiresAt?: string;
};

export interface RoomDevicesDialogProps {
  opened: boolean;
  onClose: () => void;
  roomName: string;
  devices: RoomDeviceItem[];
  onCreateCode: () => Promise<RoomCodeResult>;
  onSignOutAll: () => Promise<ActionResult>;
}

/**
 * Raumgeräte eines Bereitstellungsraums (Raumkonto, Spezifikation 19): ein
 * QR-Code für genau ein Smartphone, die angemeldeten Geräte und „alle
 * abmelden“.
 */
export function RoomDevicesDialog(props: RoomDevicesDialogProps) {
  const [code, setCode] = useState<{ url: string; until: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const createCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await props.onCreateCode();
      if (result.error || !result.code || !result.expiresAt) {
        setError(result.error ?? "Das hat nicht geklappt.");
        return;
      }
      setCode({
        url: `${window.location.origin}/raum/anmelden/${result.code}`,
        until: berlinTimeOfDay(result.expiresAt),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      opened={props.opened}
      onClose={props.onClose}
      title={`Raumgeräte ${props.roomName}`}
    >
      <Stack gap="md">
        <Text size="sm">
          Ein Smartphone im Raum nimmt Fahrzeuge an und erfasst Abgänge – ohne
          eigenes Konto und ohne Zugriff auf den Rest des Einsatzes.
        </Text>
        <ErrorAlert error={error} onClose={() => setError(null)} />
        {code ? (
          <Stack gap="xs" align="center">
            <Box bg="white" p="sm">
              <QRCode
                value={code.url}
                size={180}
                aria-label="QR-Code"
                role="img"
              />
            </Box>
            <Text size="xs" style={{ wordBreak: "break-all" }} ta="center">
              {code.url}
            </Text>
            <Text size="sm" c="dimmed">
              {`Gilt bis ${code.until} Uhr und nur für ein Gerät.`}
            </Text>
            <Button variant="default" loading={busy} onClick={createCode}>
              Neuer QR-Code
            </Button>
          </Stack>
        ) : (
          <Button loading={busy} onClick={createCode}>
            QR-Code für ein Smartphone
          </Button>
        )}
        <Stack gap={4}>
          <Text fw={600} size="sm">
            Angemeldet
          </Text>
          {props.devices.length === 0 ? (
            <Text size="sm" c="dimmed">
              Noch kein Raumgerät angemeldet.
            </Text>
          ) : (
            props.devices.map((d) => (
              <Text key={d.number} size="sm">
                {`Raumgerät ${d.number} · angemeldet ${berlinTimeOfDay(d.signedInAt)} · zuletzt ${berlinTimeOfDay(d.lastUsedAt)}`}
              </Text>
            ))
          )}
        </Stack>
        {props.devices.length > 0 && (
          <Group>
            <Button
              color="red"
              variant="light"
              onClick={() => setConfirming(true)}
            >
              Alle Raumgeräte abmelden
            </Button>
          </Group>
        )}
      </Stack>
      <ConfirmationModal
        opened={confirming}
        onClose={() => setConfirming(false)}
        title="Raumgeräte abmelden?"
        confirmLabel="Abmelden"
        confirmColor="red"
        onConfirm={props.onSignOutAll}
      >
        <Text size="sm">
          {`Alle Smartphones von ${props.roomName} sind dann abgemeldet und brauchen einen neuen QR-Code.`}
        </Text>
      </ConfirmationModal>
    </Modal>
  );
}
