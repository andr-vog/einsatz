"use client";

import {
  Button,
  Fieldset,
  Group,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import type {
  ServiceKeyName,
  ServiceKeyStatus,
} from "@/server/settings/service-keys";

export interface ServiceKeysPanelProps {
  keys: ServiceKeyStatus[];
  /** Nur eine Sitzung mit zweitem Faktor darf Schlüssel ändern. */
  mayEdit: boolean;
  onSet: (name: ServiceKeyName, value: string) => Promise<ActionResult>;
  onClear: (name: ServiceKeyName) => Promise<ActionResult>;
}

const berlinDateTime = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "short",
    timeStyle: "medium",
  }).format(new Date(iso));

function statusOf(key: ServiceKeyStatus): string {
  if (key.source === "umgebung") {
    const value = key.shown ? `: ${key.shown}` : "";
    const ignored = key.storedInAdmin
      ? " Der hier hinterlegte Wert ist unwirksam."
      : "";
    return `Aus der Umgebungsvariable ${key.name}, hat Vorrang${value}.${ignored}`;
  }
  if (key.source === "admin") {
    const value = key.shown ? ` (${key.shown})` : "";
    const when =
      key.updatedBy && key.updatedAt
        ? ` von ${key.updatedBy} am ${berlinDateTime(key.updatedAt)}`
        : "";
    return `Hinterlegt${when}${value}.`;
  }
  return "Nicht gesetzt.";
}

/**
 * Schlüssel für externe Dienste (What3Words, Traccar). Ein Geheimnis lässt
 * sich nur neu setzen oder entfernen, nie wieder ansehen; eine gesetzte
 * Umgebungsvariable hat Vorrang. Änderungen wirken sofort.
 */
export function ServiceKeysPanel({
  keys,
  mayEdit,
  onSet,
  onClear,
}: ServiceKeysPanelProps) {
  const services = [...new Set(keys.map((key) => key.service))];
  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Title order={3}>Schlüssel für externe Dienste</Title>
        <Text size="sm" c="dimmed">
          Gespeichert nur verschlüsselt; Geheimnisse lassen sich hier nur neu
          setzen oder entfernen, nicht ansehen. Eine Umgebungsvariable gleichen
          Namens auf dem Server hat Vorrang. Jede Änderung steht im
          Systemprotokoll, ohne den Wert, und wirkt sofort.
        </Text>
        {!mayEdit && (
          <Text size="sm" c="orange">
            Ändern nur nach Anmeldung mit zweitem Faktor (Passkey oder
            Authenticator-Code). Bitte ab- und neu anmelden.
          </Text>
        )}
        {services.map((service) => (
          <Stack key={service} gap="xs">
            <Text fw={600}>{service}</Text>
            {keys
              .filter((key) => key.service === service)
              .map((key) => (
                <ServiceKeyRow
                  key={key.name}
                  serviceKey={key}
                  mayEdit={mayEdit}
                  onSet={onSet}
                  onClear={onClear}
                />
              ))}
          </Stack>
        ))}
      </Stack>
    </Paper>
  );
}

function ServiceKeyRow({
  serviceKey: key,
  mayEdit,
  onSet,
  onClear,
}: {
  serviceKey: ServiceKeyStatus;
  mayEdit: boolean;
  onSet: ServiceKeysPanelProps["onSet"];
  onClear: ServiceKeysPanelProps["onClear"];
}) {
  const [value, setValue] = useState("");
  const saving = useActionRunner();
  const Input = key.secret ? PasswordInput : TextInput;

  return (
    <Fieldset legend={key.label} variant="unstyled">
      <Stack gap={4}>
        <Text size="sm">{statusOf(key)}</Text>
        {mayEdit && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void saving.run(async () => {
                const result = await onSet(key.name, value);
                if (!result.error) setValue("");
                return result;
              });
            }}
          >
            <Group gap="xs" align="flex-end">
              <Input
                label="Neuer Wert"
                value={value}
                onChange={(event) => setValue(event.currentTarget.value)}
                autoComplete={key.secret ? "new-password" : "off"}
                spellCheck={false}
                style={{ flex: 1 }}
              />
              <Button
                type="submit"
                disabled={saving.busy || !value.trim()}
                loading={saving.busy}
              >
                Speichern
              </Button>
              {key.storedInAdmin && (
                <Button
                  variant="default"
                  color="red"
                  disabled={saving.busy}
                  onClick={() => void saving.run(() => onClear(key.name))}
                >
                  Entfernen
                </Button>
              )}
            </Group>
          </form>
        )}
        <ErrorAlert
          error={saving.error}
          onClose={() => saving.setError(null)}
        />
      </Stack>
    </Fieldset>
  );
}
