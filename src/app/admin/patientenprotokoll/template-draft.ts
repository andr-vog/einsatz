import {
  CATALOG_BLOCKS,
  CATALOG_FIELDS,
  type CatalogBlock,
  type CatalogField,
  type CustomFieldType,
  catalogBlock,
  catalogField,
  hasChoices,
} from "@/patient-records/field-catalog";
import type {
  TemplateContent,
  TemplateItem,
  TemplateSection,
} from "@/patient-records/template";

/**
 * Änderungen am Entwurf einer Protokollvorlage, ohne den alten Stand zu
 * verändern. Was der Server am Ende annimmt, prüft `assertTemplateContent`.
 */

const shortId = () => crypto.randomUUID().slice(0, 8);

/** Wo ein Feld steht: Abschnitt und Position darin. */
export interface ItemAt {
  section: number;
  item: number;
}

const withSection = (
  draft: TemplateContent,
  index: number,
  change: (section: TemplateSection) => TemplateSection,
): TemplateContent => ({
  sections: draft.sections.map((s, i) => (i === index ? change(s) : s)),
});

export function addSection(draft: TemplateContent): TemplateContent {
  return {
    sections: [
      ...draft.sections,
      { id: `abschnitt-${shortId()}`, title: "Neuer Abschnitt", items: [] },
    ],
  };
}

export function renameSection(
  draft: TemplateContent,
  index: number,
  title: string,
): TemplateContent {
  return withSection(draft, index, (s) => ({ ...s, title }));
}

export function removeSection(
  draft: TemplateContent,
  index: number,
): TemplateContent {
  return { sections: draft.sections.filter((_, i) => i !== index) };
}

export function moveSection(
  draft: TemplateContent,
  index: number,
  by: -1 | 1,
): TemplateContent {
  const target = index + by;
  if (target < 0 || target >= draft.sections.length) return draft;
  const sections = [...draft.sections];
  [sections[index], sections[target]] = [sections[target], sections[index]];
  return { sections };
}

/**
 * Verschiebt ein Feld um eine Stelle; am Rand eines Abschnitts wechselt es
 * in den vorigen bzw. nächsten Abschnitt.
 */
export function moveItem(
  draft: TemplateContent,
  at: ItemAt,
  by: -1 | 1,
): TemplateContent {
  const sections = draft.sections.map((s) => ({ ...s, items: [...s.items] }));
  const from = sections[at.section];
  const [moved] = from.items.splice(at.item, 1);
  const target = at.item + by;
  if (target >= 0 && target <= from.items.length) {
    from.items.splice(target, 0, moved);
    return { sections };
  }
  const next = sections[at.section + by];
  if (!next) return draft;
  if (by < 0) next.items.push(moved);
  else next.items.unshift(moved);
  return { sections };
}

export function updateItem(
  draft: TemplateContent,
  at: ItemAt,
  change: Partial<TemplateItem>,
): TemplateContent {
  return withSection(draft, at.section, (s) => ({
    ...s,
    items: s.items.map((item, i) =>
      i === at.item ? ({ ...item, ...change } as TemplateItem) : item,
    ),
  }));
}

/** Ändert den Typ eines eigenen Felds; Auswahlwerte bleiben nur, wo es sie gibt. */
export function changeCustomType(
  draft: TemplateContent,
  at: ItemAt,
  type: CustomFieldType,
): TemplateContent {
  return withSection(draft, at.section, (s) => ({
    ...s,
    items: s.items.map((item, i) =>
      i === at.item && item.kind === "custom"
        ? { ...item, type, choices: hasChoices(type) ? item.choices : [] }
        : item,
    ),
  }));
}

export function removeItem(
  draft: TemplateContent,
  at: ItemAt,
): TemplateContent {
  return withSection(draft, at.section, (s) => ({
    ...s,
    items: s.items.filter((_, i) => i !== at.item),
  }));
}

const append = (
  draft: TemplateContent,
  section: number,
  item: TemplateItem,
): TemplateContent =>
  withSection(draft, section, (s) => ({ ...s, items: [...s.items, item] }));

export function addCatalogField(
  draft: TemplateContent,
  section: number,
  key: string,
): TemplateContent {
  const known = catalogField(key);
  if (!known) return draft;
  return append(draft, section, {
    kind: "field",
    key,
    label: known.label,
    required: false,
    extraChoices: [],
  });
}

export function addBlock(
  draft: TemplateContent,
  section: number,
  key: string,
): TemplateContent {
  const known = catalogBlock(key);
  if (!known) return draft;
  return append(draft, section, { kind: "block", key, label: known.label });
}

export function addCustomField(
  draft: TemplateContent,
  section: number,
): TemplateContent {
  return append(draft, section, {
    kind: "custom",
    id: `eigen-${shortId()}`,
    type: "text",
    label: "Neues Feld",
    required: false,
    choices: [],
  });
}

const usedKeys = (draft: TemplateContent, kind: "field" | "block") =>
  new Set(
    draft.sections.flatMap((s) =>
      s.items.flatMap((i) => (i.kind === kind ? [i.key] : [])),
    ),
  );

/** Die Katalogfelder, die noch nicht in der Vorlage stehen. */
export function unusedFields(draft: TemplateContent): CatalogField[] {
  const used = usedKeys(draft, "field");
  return CATALOG_FIELDS.filter((f) => !used.has(f.key));
}

/** Die Bausteine, die noch nicht in der Vorlage stehen. */
export function unusedBlocks(draft: TemplateContent): CatalogBlock[] {
  const used = usedKeys(draft, "block");
  return CATALOG_BLOCKS.filter((b) => !used.has(b.key));
}
