"use client";

import { Paper, Stack, Switch, Text } from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";

export interface SettingsPanelProps {
  twoFactorForAll: boolean;
  onSetTwoFactorForAll: (value: boolean) => Promise<ActionResult>;
}

/** Die Einstellungen der Anwendung; vorerst nur „2FA für alle“. */
export function SettingsPanel({
  twoFactorForAll,
  onSetTwoFactorForAll,
}: SettingsPanelProps) {
  const [checked, setChecked] = useState(twoFactorForAll);
  const saving = useActionRunner();

  return (
    <Paper withBorder p="md">
      <Stack gap="xs">
        <Switch
          label="Zwei-Faktor-Anmeldung für alle Rollen"
          checked={checked}
          disabled={saving.busy}
          onChange={(event) => {
            const value = event.currentTarget.checked;
            void saving.run(async () => {
              const result = await onSetTwoFactorForAll(value);
              if (!result.error) setChecked(value);
              return result;
            });
          }}
        />
        <Text size="sm" c="dimmed">
          Für Admin und Führung ist sie immer Pflicht. Helfer brauchen den
          zweiten Faktor nur für das, was ihn verlangt (etwa Patientenprotokolle
          lesen), Funktionskonten melden sich per Passkey an. Der Schalter wirkt
          damit derzeit auf keine Rolle.
        </Text>
        <ErrorAlert
          error={saving.error}
          onClose={() => saving.setError(null)}
        />
      </Stack>
    </Paper>
  );
}
