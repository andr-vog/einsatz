"use client";

import {
  Alert,
  Button,
  Group,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import {
  type PublicKeyCredentialCreationOptionsJSON,
  type RegistrationResponseJSON,
  startRegistration,
} from "@simplewebauthn/browser";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { passkeyRegistrationError } from "@/app/passkey-device-error";
import { useActionRunner } from "@/app/useActionRunner";
import { formatBerlinShort } from "@/time/berlin-clock";

export interface PasskeyView {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export const DEVICE_REFUSED =
  "Das Gerät hat keinen Passkey angelegt. Abgebrochen oder nicht unterstützt?";

/**
 * Die Passkeys des eigenen Kontos: auflisten, hinzufügen (nach dem aktuellen
 * Passwort) und einzeln entfernen.
 */
export function PasskeyPanel({
  passkeys,
  available,
  onStart,
  onAdd,
  onDelete,
}: {
  passkeys: PasskeyView[];
  /** Ohne Passkey-Einstellungen auf dem Server: nur der Hinweis. */
  available: boolean;
  onStart: (
    currentPassword: string,
  ) => Promise<
    ActionResult & { options?: PublicKeyCredentialCreationOptionsJSON }
  >;
  onAdd: (
    name: string,
    response: RegistrationResponseJSON,
  ) => Promise<ActionResult>;
  onDelete: (id: string, currentPassword: string) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const { busy, error, setError, run } = useActionRunner();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [added, setAdded] = useState<string | null>(null);
  const [removing, setRemoving] = useState<PasskeyView | null>(null);
  const [removePassword, setRemovePassword] = useState("");

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setAdded(null);
    let options: PublicKeyCredentialCreationOptionsJSON | undefined;
    const started = await run(async () => {
      const result = await onStart(password);
      options = result.options;
      return result;
    });
    if (!started || started.error || !options) return;
    let response: RegistrationResponseJSON;
    try {
      response = await startRegistration({ optionsJSON: options });
    } catch (error) {
      const message = passkeyRegistrationError(error, DEVICE_REFUSED);
      if (message) setError(message);
      return;
    }
    const result = await run(() => onAdd(name, response));
    if (!result || result.error) return;
    setAdded(name.trim());
    setName("");
    setPassword("");
    router.refresh();
  };

  const remove = async () => {
    if (!removing) return {};
    const result = await onDelete(removing.id, removePassword);
    if (!result.error) {
      setRemovePassword("");
      router.refresh();
    }
    return result;
  };

  return (
    <Stack maw={480}>
      <Title order={3}>Passkeys</Title>
      <Text size="sm" c="dimmed">
        Mit einem Passkey meldest du dich ohne Passwort und Code an: per
        Fingerabdruck, Gesicht oder Geräte-PIN.
      </Text>
      {passkeys.length === 0 ? (
        <Text size="sm">Noch kein Passkey hinterlegt.</Text>
      ) : (
        <Stack gap="xs" role="list" aria-label="Passkeys">
          {passkeys.map((passkey) => (
            <Paper key={passkey.id} withBorder p="xs" role="listitem">
              <Group justify="space-between" wrap="nowrap">
                <div>
                  <Text fw={600}>{passkey.name}</Text>
                  <Text size="xs" c="dimmed">
                    hinzugefügt {formatBerlinShort(passkey.createdAt)}
                    {" · "}
                    {passkey.lastUsedAt
                      ? `zuletzt genutzt ${formatBerlinShort(passkey.lastUsedAt)}`
                      : "noch nie genutzt"}
                  </Text>
                </div>
                <Button
                  variant="subtle"
                  color="red"
                  size="xs"
                  aria-label={`Passkey ${passkey.name} entfernen`}
                  onClick={() => setRemoving(passkey)}
                >
                  Entfernen
                </Button>
              </Group>
            </Paper>
          ))}
        </Stack>
      )}
      {available ? (
        <Stack component="form" onSubmit={add} gap="xs">
          {added && <Alert color="green">Passkey „{added}“ hinzugefügt.</Alert>}
          {error && (
            <Alert color="red" role="alert">
              {error}
            </Alert>
          )}
          <TextInput
            label="Bezeichnung"
            placeholder="z. B. iPhone oder Laptop"
            required
            maxLength={100}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <PasswordInput
            label="Aktuelles Passwort"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.currentTarget.value)}
          />
          <Group>
            <Button type="submit" variant="default" loading={busy}>
              Passkey hinzufügen
            </Button>
          </Group>
        </Stack>
      ) : (
        <Text size="sm" c="dimmed">
          Passkeys sind auf diesem Server nicht eingerichtet.
        </Text>
      )}
      <ConfirmationModal
        opened={removing !== null}
        onClose={() => {
          setRemoving(null);
          setRemovePassword("");
        }}
        title="Passkey entfernen?"
        confirmLabel="Entfernen"
        confirmColor="red"
        onConfirm={remove}
      >
        <Stack gap="sm">
          <Text>
            Mit „{removing?.name}“ kannst du dich danach nicht mehr anmelden.
            Deine Sitzungen auf allen anderen Geräten enden. Auf dem Gerät
            selbst bleibt der Passkey, bis du ihn dort löschst.
          </Text>
          <PasswordInput
            label="Aktuelles Passwort"
            autoComplete="current-password"
            required
            value={removePassword}
            onChange={(event) => setRemovePassword(event.currentTarget.value)}
          />
        </Stack>
      </ConfirmationModal>
    </Stack>
  );
}
