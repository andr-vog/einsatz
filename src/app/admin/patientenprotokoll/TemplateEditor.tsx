"use client";

import {
  Badge,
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
import { IconArrowDown, IconArrowUp, IconTrash } from "@tabler/icons-react";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { ErrorAlert } from "@/app/ErrorAlert";
import { IconButton } from "@/app/IconButton";
import { useActionRunner } from "@/app/useActionRunner";
import {
  CUSTOM_FIELD_TYPES,
  type CustomFieldType,
  catalogBlock,
  catalogField,
  FIELD_TYPE_LABELS,
  hasChoices,
} from "@/patient-records/field-catalog";
import type { TemplateContent, TemplateItem } from "@/patient-records/template";
import { formatBerlinShort } from "@/time/berlin-clock";
import {
  addBlock,
  addCatalogField,
  addCustomField,
  addSection,
  changeCustomType,
  moveItem,
  moveSection,
  removeItem,
  removeSection,
  renameSection,
  unusedBlocks,
  unusedFields,
  updateItem,
} from "./template-draft";

export interface TemplateEditorProps {
  draft: TemplateContent;
  /** Der gespeicherte Entwurf weicht von der veröffentlichten Fassung ab. */
  draftChanged: boolean;
  versions: { version: number; publishedAt: Date; publishedBy: string }[];
  onSave: (draft: TemplateContent) => Promise<ActionResult>;
  onPublish: () => Promise<ActionResult>;
  onDiscard: () => Promise<ActionResult>;
}

/**
 * Bearbeitet den Entwurf einer Protokollvorlage: Abschnitte und Felder
 * ordnen, umbenennen, als Pflicht markieren, Auswahlwerte ergänzen, Felder
 * aus dem Katalog, Bausteine und eigene Felder einfügen. Gespeichert wird der
 * Entwurf als Ganzes; erst „Veröffentlichen“ macht ihn zur neuen Fassung.
 */
export function TemplateEditor({
  draft: saved,
  draftChanged,
  versions,
  onSave,
  onPublish,
  onDiscard,
}: TemplateEditorProps) {
  const [draft, setDraft] = useState(saved);
  const [dirty, setDirty] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const runner = useActionRunner();
  const [current] = versions;

  const change = (next: TemplateContent) => {
    setDraft(next);
    setDirty(true);
  };

  const save = () =>
    runner.run(async () => {
      const result = await onSave(draft);
      if (!result.error) setDirty(false);
      return result;
    });

  return (
    <Stack>
      <Paper withBorder p="md">
        <Stack gap="xs">
          <Group justify="space-between">
            <Text>
              Veröffentlicht: Fassung {current.version} vom{" "}
              {formatBerlinShort(current.publishedAt)} ({current.publishedBy})
            </Text>
            <Group gap="xs">
              <Button
                variant="default"
                disabled={!dirty || runner.busy}
                onClick={() => void save()}
              >
                Entwurf speichern
              </Button>
              <Button
                color="blue"
                disabled={dirty || !draftChanged || runner.busy}
                onClick={() => void runner.run(onPublish)}
              >
                Veröffentlichen
              </Button>
              <Button
                variant="subtle"
                disabled={(!dirty && !draftChanged) || runner.busy}
                onClick={() => setDiscarding(true)}
              >
                Entwurf verwerfen
              </Button>
            </Group>
          </Group>
          {dirty && (
            <Text size="sm" c="dimmed">
              Ungespeicherte Änderungen.
            </Text>
          )}
          {!dirty && draftChanged && (
            <Text size="sm" c="dimmed">
              Der gespeicherte Entwurf ist noch nicht veröffentlicht. Neue
              Protokolle nutzen bis dahin Fassung {current.version}.
            </Text>
          )}
          <ErrorAlert
            error={runner.error}
            onClose={() => runner.setError(null)}
          />
        </Stack>
      </Paper>

      {draft.sections.map((section, s) => (
        <Paper key={section.id} withBorder p="md">
          <Stack gap="sm">
            <Group align="flex-end">
              <TextInput
                style={{ flex: "1 1 14rem" }}
                label="Abschnitt"
                value={section.title}
                onChange={(e) =>
                  change(renameSection(draft, s, e.currentTarget.value))
                }
              />
              <IconButton
                label={`Abschnitt „${section.title}“ nach oben`}
                variant="default"
                size="lg"
                disabled={s === 0}
                onClick={() => change(moveSection(draft, s, -1))}
              >
                <IconArrowUp size={16} />
              </IconButton>
              <IconButton
                label={`Abschnitt „${section.title}“ nach unten`}
                variant="default"
                size="lg"
                disabled={s === draft.sections.length - 1}
                onClick={() => change(moveSection(draft, s, 1))}
              >
                <IconArrowDown size={16} />
              </IconButton>
              <IconButton
                label={`Abschnitt „${section.title}“ entfernen`}
                variant="default"
                size="lg"
                onClick={() => change(removeSection(draft, s))}
              >
                <IconTrash size={16} />
              </IconButton>
            </Group>

            {section.items.map((item, i) => (
              <ItemRow
                key={
                  item.kind === "custom" ? item.id : `${item.kind}:${item.key}`
                }
                item={item}
                first={s === 0 && i === 0}
                last={
                  s === draft.sections.length - 1 &&
                  i === section.items.length - 1
                }
                onChange={(patch) =>
                  change(updateItem(draft, { section: s, item: i }, patch))
                }
                onType={(type) =>
                  change(changeCustomType(draft, { section: s, item: i }, type))
                }
                onMove={(by) =>
                  change(moveItem(draft, { section: s, item: i }, by))
                }
                onRemove={() =>
                  change(removeItem(draft, { section: s, item: i }))
                }
              />
            ))}

            <Group align="flex-end">
              <Select
                label="Feld aus dem Katalog"
                placeholder="Feld wählen"
                searchable
                value={null}
                data={groupedFields(draft)}
                onChange={(key) =>
                  key && change(addCatalogField(draft, s, key))
                }
                style={{ flex: "1 1 14rem" }}
              />
              <Select
                label="Baustein"
                placeholder="Baustein wählen"
                value={null}
                data={unusedBlocks(draft).map((b) => ({
                  value: b.key,
                  label: b.label,
                }))}
                onChange={(key) => key && change(addBlock(draft, s, key))}
              />
              <Button
                variant="default"
                onClick={() => change(addCustomField(draft, s))}
              >
                Eigenes Feld
              </Button>
            </Group>
          </Stack>
        </Paper>
      ))}

      <Group>
        <Button variant="default" onClick={() => change(addSection(draft))}>
          Abschnitt hinzufügen
        </Button>
      </Group>

      <Paper withBorder p="md">
        <Title order={4} mb="xs">
          Fassungen
        </Title>
        <Stack gap={2}>
          {versions.map((v) => (
            <Text key={v.version} size="sm">
              Fassung {v.version} · {formatBerlinShort(v.publishedAt)} ·{" "}
              {v.publishedBy}
            </Text>
          ))}
        </Stack>
      </Paper>

      <ConfirmationModal
        opened={discarding}
        onClose={() => setDiscarding(false)}
        title="Entwurf verwerfen"
        confirmLabel="Verwerfen"
        onConfirm={async () => {
          const result = await onDiscard();
          if (!result.error) {
            setDraft(saved);
            setDirty(false);
            setDiscarding(false);
          }
          return result;
        }}
      >
        Alle Änderungen seit Fassung {current.version} gehen verloren.
      </ConfirmationModal>
    </Stack>
  );
}

const groupedFields = (draft: TemplateContent) => {
  const groups = new Map<string, { value: string; label: string }[]>();
  for (const f of unusedFields(draft)) {
    const items = groups.get(f.group) ?? [];
    items.push({ value: f.key, label: f.label });
    groups.set(f.group, items);
  }
  return [...groups].map(([group, items]) => ({ group, items }));
};

function ItemRow({
  item,
  first,
  last,
  onChange,
  onType,
  onMove,
  onRemove,
}: {
  item: TemplateItem;
  first: boolean;
  last: boolean;
  onChange: (patch: Partial<TemplateItem>) => void;
  onType: (type: CustomFieldType) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const known =
    item.kind === "field"
      ? catalogField(item.key)
      : item.kind === "block"
        ? catalogBlock(item.key)
        : undefined;
  const kindLabel =
    item.kind === "block"
      ? "Baustein"
      : item.kind === "custom"
        ? "Eigenes Feld"
        : FIELD_TYPE_LABELS[catalogField(item.key)?.type ?? "text"];
  const name = item.label || known?.label || "Feld";

  return (
    <Paper withBorder p="sm" bg="var(--mantine-color-default-hover)">
      <Stack gap="xs">
        <Group gap="xs">
          <Badge
            variant="light"
            color={item.kind === "block" ? "grape" : "gray"}
          >
            {kindLabel}
          </Badge>
          {known && known.label !== item.label && (
            <Text size="xs" c="dimmed">
              Katalog: {known.label}
            </Text>
          )}
        </Group>
        <Group align="flex-end">
          <TextInput
            style={{ flex: "1 1 14rem" }}
            label="Beschriftung"
            aria-label={`Beschriftung von „${name}“`}
            value={item.label}
            onChange={(e) => onChange({ label: e.currentTarget.value })}
          />
          {item.kind === "custom" && (
            <Select
              label="Typ"
              allowDeselect={false}
              value={item.type}
              data={CUSTOM_FIELD_TYPES.map((t) => ({
                value: t,
                label: FIELD_TYPE_LABELS[t],
              }))}
              onChange={(type) => type && onType(type as CustomFieldType)}
              w={170}
            />
          )}
          {item.kind !== "block" && (
            <Checkbox
              label="Pflicht"
              mb={8}
              checked={item.required}
              onChange={(e) => onChange({ required: e.currentTarget.checked })}
            />
          )}
          <IconButton
            label={`„${name}“ nach oben`}
            variant="default"
            size="lg"
            disabled={first}
            onClick={() => onMove(-1)}
          >
            <IconArrowUp size={16} />
          </IconButton>
          <IconButton
            label={`„${name}“ nach unten`}
            variant="default"
            size="lg"
            disabled={last}
            onClick={() => onMove(1)}
          >
            <IconArrowDown size={16} />
          </IconButton>
          <IconButton
            label={`„${name}“ entfernen`}
            variant="default"
            size="lg"
            onClick={onRemove}
          >
            <IconTrash size={16} />
          </IconButton>
        </Group>
        <ItemDetails item={item} onChange={onChange} />
      </Stack>
    </Paper>
  );
}

function ItemDetails({
  item,
  onChange,
}: {
  item: TemplateItem;
  onChange: (patch: Partial<TemplateItem>) => void;
}) {
  if (item.kind === "block") {
    return (
      <Text size="sm" c="dimmed">
        {catalogBlock(item.key)?.description}
      </Text>
    );
  }
  if (item.kind === "custom") {
    if (!hasChoices(item.type)) return null;
    return (
      <TagsInput
        label="Auswahlwerte"
        description="Mit Enter übernehmen."
        value={item.choices}
        onChange={(choices) => onChange({ choices })}
      />
    );
  }
  const known = catalogField(item.key);
  if (!known) return null;
  const hint = known.hint && (
    <Text size="sm" c="dimmed">
      {known.hint}
    </Text>
  );
  if (!hasChoices(known.type)) return hint || null;
  if (known.sharedChoices) {
    return (
      <Text size="sm" c="dimmed">
        Die Werte werden unten auf der Übersicht unter „Statistik“ gepflegt.
      </Text>
    );
  }
  const builtIn = known.choices?.join(" · ");
  if (known.fixedChoices) {
    return (
      <Text size="sm" c="dimmed">
        Feste Werte: {builtIn}
      </Text>
    );
  }
  return (
    <Stack gap={4}>
      {builtIn && (
        <Text size="sm" c="dimmed">
          Mitgeliefert: {builtIn}
          {known.freeText ? " · Freitext möglich" : ""}
        </Text>
      )}
      {hint}
      <TagsInput
        label="Weitere Auswahlwerte"
        description="Mit Enter übernehmen."
        value={item.extraChoices}
        onChange={(extraChoices) => onChange({ extraChoices })}
      />
    </Stack>
  );
}
