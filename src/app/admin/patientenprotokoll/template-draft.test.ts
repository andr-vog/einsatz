import { describe, expect, it } from "vitest";
import {
  CATALOG_BLOCKS,
  CATALOG_FIELDS,
} from "@/patient-records/field-catalog";
import type { TemplateContent } from "@/patient-records/template";
import { assertTemplateContent } from "@/server/patient-records/template-content";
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

const field = (key: string) => ({
  kind: "field" as const,
  key,
  label: key,
  required: false,
  extraChoices: [],
});

const draft: TemplateContent = {
  sections: [
    {
      id: "a",
      title: "A",
      items: [field("personalien.vorname"), field("personalien.nachname")],
    },
    { id: "b", title: "B", items: [field("befund.naca")] },
  ],
};

const keys = (d: TemplateContent) =>
  d.sections.map((s) =>
    s.items.map((i) => (i.kind === "custom" ? i.id : i.key)),
  );

describe("template draft", () => {
  it("adds, renames, moves and removes sections without touching the old draft", () => {
    const added = addSection(draft);
    expect(added.sections).toHaveLength(3);
    expect(added.sections[2]).toMatchObject({
      title: "Neuer Abschnitt",
      items: [],
    });
    expect(added.sections[2].id).toMatch(/^abschnitt-[a-z0-9-]+$/);
    expect(renameSection(draft, 1, "Befund").sections[1].title).toBe("Befund");
    expect(moveSection(draft, 1, -1).sections.map((s) => s.id)).toEqual([
      "b",
      "a",
    ]);
    expect(moveSection(draft, 0, -1)).toBe(draft);
    expect(removeSection(draft, 0).sections.map((s) => s.id)).toEqual(["b"]);
    expect(draft.sections).toHaveLength(2);
  });

  it("moves a field within its section and across the section border", () => {
    expect(keys(moveItem(draft, { section: 0, item: 0 }, 1))).toEqual([
      ["personalien.nachname", "personalien.vorname"],
      ["befund.naca"],
    ]);
    expect(keys(moveItem(draft, { section: 0, item: 1 }, 1))).toEqual([
      ["personalien.vorname"],
      ["personalien.nachname", "befund.naca"],
    ]);
    expect(keys(moveItem(draft, { section: 1, item: 0 }, -1))).toEqual([
      ["personalien.vorname", "personalien.nachname", "befund.naca"],
      [],
    ]);
    expect(moveItem(draft, { section: 0, item: 0 }, -1)).toBe(draft);
    expect(moveItem(draft, { section: 1, item: 0 }, 1)).toBe(draft);
  });

  it("changes and removes a field", () => {
    const changed = updateItem(
      draft,
      { section: 0, item: 1 },
      { label: "Name", required: true },
    );
    expect(changed.sections[0].items[1]).toMatchObject({
      label: "Name",
      required: true,
    });
    expect(keys(removeItem(draft, { section: 0, item: 0 }))[0]).toEqual([
      "personalien.nachname",
    ]);
  });

  it("adds catalog fields, blocks and custom fields that the server accepts", () => {
    let next = addCatalogField(draft, 1, "uebergabe.transportziel");
    next = addBlock(next, 1, "messwerte");
    next = addCustomField(next, 1);
    expect(next.sections[1].items.slice(1)).toMatchObject([
      { kind: "field", key: "uebergabe.transportziel", label: "Transportziel" },
      { kind: "block", key: "messwerte", label: "Messwerte / Überwachung" },
      { kind: "custom", type: "text", label: "Neues Feld", choices: [] },
    ]);
    expect(assertTemplateContent(next)).toEqual(next);
    expect(addCatalogField(draft, 0, "gibt.es-nicht")).toBe(draft);
    expect(addBlock(draft, 0, "foto")).toBe(draft);
  });

  it("keeps choices only for custom choice types", () => {
    let next = addCustomField(draft, 0);
    const at = { section: 0, item: 2 };
    next = changeCustomType(next, at, "multi");
    next = updateItem(next, at, { choices: ["a"] });
    expect(next.sections[0].items[2]).toMatchObject({
      type: "multi",
      choices: ["a"],
    });
    next = changeCustomType(next, at, "number");
    expect(next.sections[0].items[2]).toMatchObject({
      type: "number",
      choices: [],
    });
  });

  it("offers only catalog fields and blocks not yet in the template", () => {
    expect(unusedFields(draft)).toHaveLength(CATALOG_FIELDS.length - 3);
    expect(unusedFields(draft).map((f) => f.key)).not.toContain("befund.naca");
    const withBlock = addBlock(draft, 0, "xabcde");
    expect(unusedBlocks(withBlock).map((b) => b.key)).not.toContain("xabcde");
    expect(unusedBlocks(withBlock)).toHaveLength(CATALOG_BLOCKS.length - 1);
  });
});
