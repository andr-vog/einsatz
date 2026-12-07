"use client";

import {
  Alert,
  Button,
  Group,
  Modal,
  NativeSelect,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { type FormEvent, useState } from "react";
import type { ActionResult } from "@/app/action-result";

export interface ConvertToHelferInput {
  firstName: string;
  lastName: string;
  organizationalUnitId: string;
}

export interface ConvertToHelferModalProps {
  /** Das Konto mit alter Rolle, das umgewandelt wird; null schließt. */
  account: { id: string; username: string; mitarbeit: boolean } | null;
  /** Gliederungen mit Kürzel. */
  units: { id: string; name: string; abbreviation: string }[];
  onConvert: (id: string, input: ConvertToHelferInput) => Promise<ActionResult>;
  onClose: () => void;
}

/**
 * Wandelt ein Konto mit einer alten Rolle (Mitarbeit, Einsatzleiter mobil)
 * in einen Helfer um (Spezifikation 24): Vorname, Nachname und Gliederung
 * kommen dazu; Nutzername, Passwort und Passkeys bleiben.
 */
export function ConvertToHelferModal({
  account,
  units,
  onConvert,
  onClose,
}: ConvertToHelferModalProps) {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [unitId, setUnitId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setFirstName("");
    setLastName("");
    setUnitId("");
    setError(null);
    onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!account) return;
    setBusy(true);
    try {
      const result = await onConvert(account.id, {
        firstName,
        lastName,
        organizationalUnitId: unitId,
      });
      if (result.error) setError(result.error);
      else close();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      opened={account !== null}
      onClose={close}
      title="In Helfer umwandeln"
    >
      {account && (
        <form onSubmit={submit}>
          <Stack gap="sm">
            <Text size="sm">
              <strong>{account.username}</strong> wird Helfer: Rechte gibt es
              dann nur noch aus der Einteilung. Nutzername, Passwort und
              Passkeys bleiben, alle Sitzungen enden.
              {account.mitarbeit &&
                " Wo das Konto einem laufenden oder vorbereiteten Rahmeneinsatz zugewiesen ist, wird es dort als Führungsassistenz eingeteilt."}
            </Text>
            {error && (
              <Alert color="red" role="alert">
                {error}
              </Alert>
            )}
            <TextInput
              label="Vorname"
              value={firstName}
              onChange={(e) => setFirstName(e.currentTarget.value)}
              required
            />
            <TextInput
              label="Nachname"
              value={lastName}
              onChange={(e) => setLastName(e.currentTarget.value)}
              required
            />
            <NativeSelect
              label="Gliederung"
              value={unitId}
              onChange={(e) => setUnitId(e.currentTarget.value)}
              data={[
                { value: "", label: "Bitte wählen" },
                ...units.map((u) => ({
                  value: u.id,
                  label: `${u.name} (${u.abbreviation})`,
                })),
              ]}
              required
            />
            <Group justify="flex-end">
              <Button variant="default" onClick={close}>
                Abbrechen
              </Button>
              <Button type="submit" loading={busy}>
                Umwandeln
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Modal>
  );
}
