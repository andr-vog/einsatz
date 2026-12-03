"use client";

import { Alert, Button, Group, Modal, Paper, Stack, Text } from "@mantine/core";
import { useState } from "react";
import type { PasskeyView } from "@/app/account/PasskeyPanel";
import type { ActionResult } from "@/app/action-result";
import { formatBerlinShort } from "@/time/berlin-clock";

/**
 * Die Passkeys eines anderen Kontos für Admins: ansehen und einzeln
 * entfernen, etwa wenn ein Gerät verloren ging.
 */
export function AccountPasskeysModal({
  account,
  onRemove,
  onClose,
}: {
  account: { username: string; passkeys: PasskeyView[] } | null;
  onRemove: (passkeyId: string) => Promise<ActionResult>;
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const remove = async (id: string) => {
    setPending(true);
    try {
      setError((await onRemove(id)).error ?? null);
    } finally {
      setPending(false);
    }
  };

  const close = () => {
    setError(null);
    onClose();
  };

  return (
    <Modal
      opened={account !== null}
      onClose={close}
      title={`Passkeys von ${account?.username ?? ""}`}
      centered
    >
      {account && (
        <Stack>
          <Text size="sm">
            Ein entfernter Passkey meldet nicht mehr an. Alle Sitzungen von{" "}
            {account.username} enden dabei, auch die auf dem Gerät.
          </Text>
          {error && (
            <Alert color="red" role="alert">
              {error}
            </Alert>
          )}
          {account.passkeys.length === 0 ? (
            <Text size="sm">{account.username} hat keinen Passkey mehr.</Text>
          ) : (
            <Stack
              gap="xs"
              role="list"
              aria-label={`Passkeys von ${account.username}`}
            >
              {account.passkeys.map((passkey) => (
                <Paper key={passkey.id} withBorder p="xs" role="listitem">
                  <Group justify="space-between" wrap="nowrap">
                    <div>
                      <Text fw={600} style={{ overflowWrap: "anywhere" }}>
                        {passkey.name}
                      </Text>
                      <Text size="xs" c="dimmed">
                        hinzugefügt {formatBerlinShort(passkey.createdAt)}
                        {" · "}
                        {passkey.lastUsedAt
                          ? `zuletzt genutzt ${formatBerlinShort(passkey.lastUsedAt)}`
                          : "noch nie genutzt"}
                      </Text>
                    </div>
                    <Button
                      variant="light"
                      color="red"
                      size="xs"
                      disabled={pending}
                      style={{ flexShrink: 0 }}
                      aria-label={`Passkey ${passkey.name} entfernen`}
                      onClick={() => remove(passkey.id)}
                    >
                      Entfernen
                    </Button>
                  </Group>
                </Paper>
              ))}
            </Stack>
          )}
          <Group justify="flex-end">
            <Button onClick={close}>Fertig</Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
