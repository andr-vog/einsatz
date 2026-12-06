"use client";

import {
  ActionIcon,
  Button,
  Group,
  NativeSelect,
  NumberInput,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import {
  UHS_SECTION_COLOR_LABELS,
  UHS_SECTION_COLORS,
  UHS_SECTION_NAME_MAX,
  UHS_SECTION_PLACES_MAX,
  type UhsSectionColor,
  type UhsSectionInput,
} from "./uhs-section";

/** Ein Bereich in der Bearbeitung; `id` fehlt bei einem neuen. */
export interface EditableSection extends UhsSectionInput {
  id?: string;
}

/** Name, Plätze und Farbe eines Bereichs als eine Zeile. */
export function SectionFields({
  value,
  onChange,
  of,
}: {
  value: UhsSectionInput;
  onChange: (value: UhsSectionInput) => void;
  /** Wessen Felder, für Screenreader: „„Sichtung““ oder „des neuen Bereichs“. */
  of: string;
}) {
  return (
    <Group gap="xs" align="flex-end" wrap="nowrap" style={{ flex: 1 }}>
      <TextInput
        label="Name"
        aria-label={`Name ${of}`}
        value={value.name}
        maxLength={UHS_SECTION_NAME_MAX}
        onChange={(e) => onChange({ ...value, name: e.currentTarget.value })}
        style={{ flex: 1 }}
      />
      <NumberInput
        label="Plätze"
        aria-label={`Plätze ${of}`}
        value={value.places ?? ""}
        min={1}
        max={UHS_SECTION_PLACES_MAX}
        allowDecimal={false}
        w={80}
        onChange={(v) =>
          onChange({ ...value, places: typeof v === "number" ? v : null })
        }
      />
      <NativeSelect
        label="Farbe"
        aria-label={`Farbe ${of}`}
        value={value.color ?? ""}
        w={110}
        data={[
          { value: "", label: "keine" },
          ...UHS_SECTION_COLORS.map((c) => ({
            value: c,
            label: UHS_SECTION_COLOR_LABELS[c],
          })),
        ]}
        onChange={(e) =>
          onChange({
            ...value,
            color: (e.currentTarget.value || null) as UhsSectionColor | null,
          })
        }
      />
    </Group>
  );
}

export interface UhsSectionsEditorProps {
  sections: (UhsSectionInput & { id: string })[];
  onCreate: (section: UhsSectionInput) => Promise<ActionResult>;
  onUpdate: (id: string, section: UhsSectionInput) => Promise<ActionResult>;
  onMove: (id: string, direction: "up" | "down") => Promise<ActionResult>;
  onRetire: (id: string) => Promise<ActionResult>;
}

const same = (a: UhsSectionInput, b: UhsSectionInput) =>
  a.name.trim() === b.name.trim() &&
  a.places === b.places &&
  a.color === b.color;

/**
 * Die Bereiche einer UHS pflegen (Spezifikation 22): ändern, verschieben,
 * stilllegen, anlegen. Jede Zeile speichert für sich.
 */
export function UhsSectionsEditor(props: UhsSectionsEditorProps) {
  const [drafts, setDrafts] = useState<Record<string, UhsSectionInput>>({});
  const [fresh, setFresh] = useState<UhsSectionInput>({
    name: "",
    places: null,
    color: null,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [retiring, setRetiring] = useState<string | null>(null);

  const run = async (key: string, action: () => Promise<ActionResult>) => {
    setBusy(key);
    setError(null);
    try {
      const result = await action();
      if (result.error) setError(result.error);
      return !result.error;
    } finally {
      setBusy(null);
    }
  };

  return (
    <Stack gap="sm">
      <ErrorAlert error={error} onClose={() => setError(null)} />
      {props.sections.map((section, index) => {
        const draft = drafts[section.id] ?? section;
        return (
          <Group key={section.id} gap="xs" align="flex-end" wrap="nowrap">
            <SectionFields
              of={`von „${section.name}“`}
              value={draft}
              onChange={(value) =>
                setDrafts((d) => ({ ...d, [section.id]: value }))
              }
            />
            <ActionIcon
              variant="default"
              size="lg"
              aria-label={`${section.name} nach oben`}
              disabled={index === 0 || busy !== null}
              onClick={() =>
                run(section.id, () => props.onMove(section.id, "up"))
              }
            >
              ↑
            </ActionIcon>
            <ActionIcon
              variant="default"
              size="lg"
              aria-label={`${section.name} nach unten`}
              disabled={index === props.sections.length - 1 || busy !== null}
              onClick={() =>
                run(section.id, () => props.onMove(section.id, "down"))
              }
            >
              ↓
            </ActionIcon>
            {same(draft, section) ? (
              <Button
                variant={retiring === section.id ? "filled" : "subtle"}
                color="red"
                disabled={busy !== null}
                onClick={async () => {
                  if (retiring !== section.id) {
                    setRetiring(section.id);
                    return;
                  }
                  setRetiring(null);
                  await run(section.id, () => props.onRetire(section.id));
                }}
              >
                {retiring === section.id
                  ? "Wirklich stilllegen?"
                  : "Stilllegen"}
              </Button>
            ) : (
              <Button
                loading={busy === section.id}
                onClick={async () => {
                  if (
                    await run(section.id, () =>
                      props.onUpdate(section.id, {
                        name: draft.name,
                        places: draft.places,
                        color: draft.color,
                      }),
                    )
                  ) {
                    setDrafts(({ [section.id]: _, ...rest }) => rest);
                  }
                }}
              >
                Speichern
              </Button>
            )}
          </Group>
        );
      })}
      <Text size="sm" fw={600} mt="sm">
        Neuer Bereich
      </Text>
      <Group gap="xs" align="flex-end" wrap="nowrap">
        <SectionFields
          of="des neuen Bereichs"
          value={fresh}
          onChange={setFresh}
        />
        <Button
          loading={busy === "neu"}
          disabled={!fresh.name.trim()}
          onClick={async () => {
            if (await run("neu", () => props.onCreate(fresh))) {
              setFresh({ name: "", places: null, color: null });
            }
          }}
        >
          Anlegen
        </Button>
      </Group>
    </Stack>
  );
}
