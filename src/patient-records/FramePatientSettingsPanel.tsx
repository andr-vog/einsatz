"use client";

import {
  Button,
  Checkbox,
  Group,
  Paper,
  Select,
  Stack,
  TagsInput,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { IconButton } from "@/app/IconButton";
import {
  CUSTOM_FIELD_TYPES,
  type CustomFieldType,
  FIELD_TYPE_LABELS,
  hasChoices,
  PROTOCOL_KIND_LABELS,
  PROTOCOL_KINDS,
  type ProtocolKind,
} from "./field-catalog";
import type { FrameExtraField, FramePatientSettings } from "./frame-settings";

export interface FramePatientSettingsPanelProps {
  settings: FramePatientSettings;
  onSave: (settings: FramePatientSettings) => Promise<ActionResult>;
}

const newField = (): FrameExtraField => ({
  kind: "custom",
  id: `eigen-re-${crypto.randomUUID().slice(0, 8)}`,
  type: "text",
  label: "",
  required: false,
  choices: [],
  kinds: [...PROTOCOL_KINDS],
});

const toggle = <T,>(list: readonly T[], value: T, on: boolean): T[] =>
  on ? [...list, value] : list.filter((v) => v !== value);

/**
 * Das Patientenprotokoll dieses Rahmeneinsatzes, eingestellt von der Führung
 * (Spezifikation 20): welche Protokollarten die Geräte anbieten und welche
 * eigenen Felder, etwa „Läufernummer“, vorn im Protokoll dazukommen. Gilt für
 * Protokolle, die danach angelegt werden.
 */
export function FramePatientSettingsPanel(
  props: FramePatientSettingsPanelProps,
) {
  const router = useRouter();
  const [settings, setSettings] = useState(props.settings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const change = (next: FramePatientSettings) => {
    setSettings(next);
    setSaved(false);
  };
  const changeField = (index: number, patch: Partial<FrameExtraField>) =>
    change({
      ...settings,
      extraFields: settings.extraFields.map((f, i) =>
        i === index ? { ...f, ...patch } : f,
      ),
    });

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await props.onSave(settings);
      if (result.error) {
        setError(result.error);
        return;
      }
      setSaved(true);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="sm">
      <Title order={2} size="h4">
        Einstellungen für diesen Rahmeneinsatz
      </Title>
      <Text size="sm" c="dimmed">
        Gilt für Protokolle, die danach angelegt werden; angelegte bleiben, wie
        sie sind.
      </Text>
      <ErrorAlert error={error} onClose={() => setError(null)} />
      <Checkbox.Group
        label="Angebotene Protokollarten"
        value={PROTOCOL_KINDS.filter(
          (k) => !settings.disabledKinds.includes(k),
        )}
        onChange={(offered) =>
          change({
            ...settings,
            disabledKinds: PROTOCOL_KINDS.filter((k) => !offered.includes(k)),
          })
        }
      >
        <Group gap="md" mt={4}>
          {PROTOCOL_KINDS.map((kind) => (
            <Checkbox
              key={kind}
              value={kind}
              label={PROTOCOL_KIND_LABELS[kind]}
            />
          ))}
        </Group>
      </Checkbox.Group>
      <Stack gap="xs">
        <Text size="sm" fw={500}>
          Ergänzte Felder
        </Text>
        {settings.extraFields.length === 0 && (
          <Text size="sm" c="dimmed">
            Keine. Ergänzte Felder stehen im Protokoll vorn unter „Angaben zum
            Rahmeneinsatz“, z. B. eine Läufernummer.
          </Text>
        )}
        {settings.extraFields.map((field, index) => (
          <ExtraFieldRow
            key={field.id}
            field={field}
            onChange={(patch) => changeField(index, patch)}
            onRemove={() =>
              change({
                ...settings,
                extraFields: settings.extraFields.filter((_, i) => i !== index),
              })
            }
          />
        ))}
        <Group>
          <Button
            size="xs"
            variant="default"
            leftSection={<IconPlus size={14} />}
            onClick={() =>
              change({
                ...settings,
                extraFields: [...settings.extraFields, newField()],
              })
            }
          >
            Feld ergänzen
          </Button>
        </Group>
      </Stack>
      <Group>
        <Button onClick={save} loading={busy}>
          Einstellungen speichern
        </Button>
        {saved && (
          <Text size="sm" c="green">
            Gespeichert.
          </Text>
        )}
      </Group>
    </Stack>
  );
}

function ExtraFieldRow({
  field,
  onChange,
  onRemove,
}: {
  field: FrameExtraField;
  onChange: (patch: Partial<FrameExtraField>) => void;
  onRemove: () => void;
}) {
  const name = field.label.trim() || "Neues Feld";
  return (
    <Paper withBorder p="sm" bg="var(--mantine-color-default-hover)">
      <Stack gap="xs">
        <Group align="flex-end">
          <TextInput
            style={{ flex: "1 1 14rem" }}
            label="Beschriftung"
            aria-label={`Beschriftung von „${name}“`}
            placeholder="z. B. Läufernummer"
            value={field.label}
            onChange={(e) => onChange({ label: e.currentTarget.value })}
          />
          <Select
            label="Typ"
            aria-label={`Typ von „${name}“`}
            allowDeselect={false}
            value={field.type}
            data={CUSTOM_FIELD_TYPES.map((t) => ({
              value: t,
              label: FIELD_TYPE_LABELS[t],
            }))}
            onChange={(type) =>
              type &&
              onChange({
                type: type as CustomFieldType,
                choices: hasChoices(type as CustomFieldType)
                  ? field.choices
                  : [],
              })
            }
            w={170}
          />
          <Checkbox
            label="Pflicht"
            mb={8}
            checked={field.required}
            onChange={(e) => onChange({ required: e.currentTarget.checked })}
          />
          <IconButton
            label={`„${name}“ entfernen`}
            variant="default"
            size="lg"
            onClick={onRemove}
          >
            <IconTrash size={16} />
          </IconButton>
        </Group>
        {hasChoices(field.type) && (
          <TagsInput
            label="Auswahlwerte"
            description="Mit Enter übernehmen."
            value={field.choices}
            onChange={(choices) => onChange({ choices })}
          />
        )}
        <Group gap="md">
          <Text size="sm" c="dimmed">
            In:
          </Text>
          {PROTOCOL_KINDS.map((kind: ProtocolKind) => (
            <Checkbox
              key={kind}
              size="xs"
              label={PROTOCOL_KIND_LABELS[kind]}
              aria-label={`„${name}“ in ${PROTOCOL_KIND_LABELS[kind]}`}
              checked={field.kinds.includes(kind)}
              onChange={(e) =>
                onChange({
                  kinds: PROTOCOL_KINDS.filter((k) =>
                    toggle(field.kinds, kind, e.currentTarget.checked).includes(
                      k,
                    ),
                  ),
                })
              }
            />
          ))}
        </Group>
      </Stack>
    </Paper>
  );
}
