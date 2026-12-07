"use client";

import {
  Alert,
  Button,
  PasswordInput,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";

/**
 * Die persönliche Tablet-PIN (Spezifikation 24): Damit entsperrt die Person
 * ein UHS-Tablet ihrer UHS; ihr Name steht dann an jedem Eintrag.
 */
export function DevicePinPanel({
  set,
  onSave,
}: {
  /** Ob schon eine Tablet-PIN gesetzt ist. */
  set: boolean;
  onSave: (pin: string) => Promise<ActionResult>;
}) {
  const action = useActionRunner();
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [saved, setSaved] = useState(false);
  const mismatch = again !== "" && pin !== again;
  return (
    <Stack maw={360} gap="sm">
      <Title order={3} size="h4">
        Tablet-PIN
      </Title>
      <Text size="sm" c="dimmed">
        Damit entsperrst du ein UHS-Tablet, wenn du in dessen UHS eingeteilt
        bist: Namen wählen, Tablet-PIN eingeben. Vier bis acht Ziffern, nicht
        dein Passwort.{" "}
        {set
          ? "Eine Tablet-PIN ist gesetzt."
          : "Noch keine Tablet-PIN gesetzt."}
      </Text>
      {saved && <Alert color="green">Tablet-PIN gespeichert.</Alert>}
      <ErrorAlert error={action.error} onClose={() => action.setError(null)} />
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (mismatch) return;
          const result = await action.run(() => onSave(pin));
          if (result && !result.error) {
            setSaved(true);
            setPin("");
            setAgain("");
          }
        }}
      >
        <Stack gap="sm">
          <PasswordInput
            label={set ? "Neue Tablet-PIN" : "Tablet-PIN"}
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => {
              setSaved(false);
              setPin(e.currentTarget.value);
            }}
            required
          />
          <PasswordInput
            label="Tablet-PIN wiederholen"
            inputMode="numeric"
            autoComplete="off"
            value={again}
            onChange={(e) => setAgain(e.currentTarget.value)}
            error={mismatch ? "Die beiden PINs sind verschieden." : undefined}
            required
          />
          <Button
            type="submit"
            w="fit-content"
            loading={action.busy}
            disabled={!pin || mismatch}
          >
            Tablet-PIN speichern
          </Button>
        </Stack>
      </form>
    </Stack>
  );
}
