"use client";

import {
  Autocomplete,
  Button,
  Checkbox,
  Chip,
  Group,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import { catalogField, type FieldType } from "./field-catalog";
import { fromLocalInput, toLocalInput } from "./record-format";
import { isSignature } from "./record-values";
import { SignatureField } from "./SignaturePad";
import type { TemplateItem, TemplateSnapshot } from "./template";

/** Die Auswahlwerte eines Felds und ob Freitext geht. */
export function choicesOf(
  item: TemplateItem,
  snapshot: TemplateSnapshot,
): { choices: string[]; freeText: boolean } {
  if (item.kind === "custom") return { choices: item.choices, freeText: false };
  if (item.kind !== "field") return { choices: [], freeText: false };
  const field = catalogField(item.key);
  if (field?.sharedChoices === "statistik-einsatzart") {
    return { choices: snapshot.statistics.einsatzart, freeText: false };
  }
  if (field?.sharedChoices === "statistik-einsatzkriterien") {
    return { choices: snapshot.statistics.einsatzkriterien, freeText: false };
  }
  return {
    choices: [...(field?.choices ?? []), ...item.extraChoices],
    freeText: field?.freeText === true,
  };
}

/** Eine Gruppe großer Auswahlknöpfe, einer oder mehrere wählbar. */
export function ChoiceChips({
  choices,
  value,
  onChange,
  multiple,
  disabled,
}: {
  choices: readonly string[];
  value: string[];
  onChange: (value: string[]) => void;
  multiple: boolean;
  disabled?: boolean;
}) {
  return (
    <Group gap={6}>
      {choices.map((choice) => {
        const checked = value.includes(choice);
        return (
          <Chip
            key={choice}
            size="md"
            radius="sm"
            checked={checked}
            disabled={disabled}
            onChange={() => {
              if (multiple) {
                onChange(
                  checked
                    ? value.filter((v) => v !== choice)
                    : [...value, choice],
                );
              } else {
                onChange(checked ? [] : [choice]);
              }
            }}
          >
            {choice}
          </Chip>
        );
      })}
    </Group>
  );
}

const asText = (value: unknown) => (typeof value === "string" ? value : "");
const asList = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];

/** Freitext neben einer Mehrfachauswahl: als weiterer Wert hinzufügen. */
function AddFreeText({
  onAdd,
  disabled,
}: {
  onAdd: (text: string) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState("");
  return (
    <Group gap="xs" align="flex-end">
      <TextInput
        placeholder="Freitext"
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
        disabled={disabled}
        style={{ flex: 1 }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && text.trim()) {
            e.preventDefault();
            onAdd(text.trim());
            setText("");
          }
        }}
      />
      <Button
        variant="default"
        disabled={disabled || !text.trim()}
        onClick={() => {
          onAdd(text.trim());
          setText("");
        }}
      >
        Hinzufügen
      </Button>
    </Group>
  );
}

export interface FieldInputProps {
  item: TemplateItem;
  type: FieldType;
  snapshot: TemplateSnapshot;
  value: unknown;
  onChange: (value: unknown) => void;
  disabled?: boolean;
  /** Namen für Personalfelder, z. B. wer an diesem Protokoll schrieb. */
  people: string[];
  /** Ob Zeitfelder „jetzt“ anbieten; nicht bei der Nacherfassung. */
  offerNow: boolean;
}

/**
 * Ein einfaches Feld einer Vorlage, je nach Grundtyp: große Auswahlknöpfe
 * statt Freitext, wo es geht; Zeitfelder mit „jetzt“, Personalfelder mit
 * Vorschlägen, Ortsfelder mit Gerätestandort, ohne Ortssuche bei Dritten
 * (Entscheidung 17).
 */
export function FieldInput(props: FieldInputProps) {
  const { item, type, value, onChange, disabled } = props;
  const label = (
    <>
      {item.label}
      {item.kind !== "block" && item.required ? " *" : ""}
    </>
  );
  switch (type) {
    case "text":
      return (
        <TextInput
          label={label}
          value={asText(value)}
          onChange={(e) => onChange(e.currentTarget.value)}
          disabled={disabled}
        />
      );
    case "memo":
      return (
        <Textarea
          label={label}
          autosize
          minRows={2}
          value={asText(value)}
          onChange={(e) => onChange(e.currentTarget.value)}
          disabled={disabled}
        />
      );
    case "number":
      return (
        <TextInput
          label={label}
          inputMode="decimal"
          value={asText(value)}
          onChange={(e) => onChange(e.currentTarget.value)}
          disabled={disabled}
        />
      );
    case "date":
      return (
        <TextInput
          label={label}
          type="date"
          value={asText(value)}
          onChange={(e) => onChange(e.currentTarget.value)}
          disabled={disabled}
        />
      );
    case "datetime":
      return (
        <Group gap="xs" align="flex-end" wrap="nowrap">
          <TextInput
            label={label}
            type="datetime-local"
            value={toLocalInput(asText(value))}
            onChange={(e) => onChange(fromLocalInput(e.currentTarget.value))}
            disabled={disabled}
            style={{ flex: 1 }}
          />
          {props.offerNow && (
            <Button
              variant="default"
              disabled={disabled}
              onClick={() => onChange(new Date().toISOString())}
            >
              jetzt
            </Button>
          )}
        </Group>
      );
    case "bool":
      return (
        <Checkbox
          size="md"
          label={label}
          checked={value === true}
          onChange={(e) => onChange(e.currentTarget.checked)}
          disabled={disabled}
        />
      );
    case "signature":
      return (
        <SignatureField
          label={item.label}
          value={isSignature(value) ? value : null}
          onChange={onChange}
          disabled={disabled}
        />
      );
    case "person":
      return (
        <Autocomplete
          label={label}
          data={props.people}
          value={asText(value)}
          onChange={onChange}
          disabled={disabled}
        />
      );
    case "place":
      return <PlaceInput {...props} label={label} />;
    case "choice":
    case "multi": {
      const { choices, freeText } = choicesOf(item, props.snapshot);
      const selected = type === "multi" ? asList(value) : [asText(value)];
      const own = selected.filter((v) => v && !choices.includes(v));
      return (
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            {label}
          </Text>
          <ChoiceChips
            choices={[...choices, ...own]}
            value={selected}
            multiple={type === "multi"}
            disabled={disabled}
            onChange={(next) =>
              onChange(type === "multi" ? next : (next[0] ?? ""))
            }
          />
          {freeText &&
            (type === "multi" ? (
              <AddFreeText
                disabled={disabled}
                onAdd={(text) =>
                  onChange(
                    selected.includes(text) ? selected : [...selected, text],
                  )
                }
              />
            ) : (
              <TextInput
                placeholder="Freitext"
                value={own[0] ?? ""}
                onChange={(e) => onChange(e.currentTarget.value)}
                disabled={disabled}
              />
            ))}
        </Stack>
      );
    }
  }
}

/** Ein Ort: Freitext oder der Standort des Geräts als Koordinate. */
function PlaceInput(props: FieldInputProps & { label: React.ReactNode }) {
  const [locating, setLocating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const locate = () => {
    if (!navigator.geolocation) {
      setProblem("Dieses Gerät gibt keinen Standort an.");
      return;
    }
    setLocating(true);
    setProblem(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const { latitude, longitude, accuracy } = position.coords;
        props.onChange(
          `${latitude.toFixed(5)}, ${longitude.toFixed(5)} (±${Math.round(accuracy)} m)`,
        );
      },
      () => {
        setLocating(false);
        setProblem("Der Standort ließ sich nicht bestimmen.");
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };
  return (
    <Group gap="xs" align="flex-end" wrap="nowrap">
      <TextInput
        label={props.label}
        value={asText(props.value)}
        onChange={(e) => props.onChange(e.currentTarget.value)}
        disabled={props.disabled}
        error={problem}
        style={{ flex: 1 }}
      />
      <Button
        variant="default"
        loading={locating}
        disabled={props.disabled}
        onClick={locate}
      >
        Standort
      </Button>
    </Group>
  );
}
