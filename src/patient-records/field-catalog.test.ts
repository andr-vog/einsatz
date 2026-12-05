import { describe, expect, it } from "vitest";
import {
  CATALOG_BLOCKS,
  CATALOG_FIELDS,
  catalogBlock,
  catalogField,
  DECLARATION_TEXTS,
  hasChoices,
  isCustomFieldType,
  isDeclarationText,
  isProtocolKind,
  PROTOCOL_KINDS,
} from "./field-catalog";

describe("Feldkatalog", () => {
  it("has every key once, as group.name in lower case", () => {
    const keys = CATALOG_FIELDS.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key).toMatch(/^[a-z]+\.[a-z0-9-]+$/);
  });

  it("gives every choice field its values, a shared list or free text", () => {
    for (const f of CATALOG_FIELDS.filter((f) => hasChoices(f.type))) {
      expect(
        (f.choices?.length ?? 0) > 0 || f.sharedChoices || f.freeText,
        f.key,
      ).toBeTruthy();
    }
  });

  it("gives choices only to choice fields", () => {
    for (const f of CATALOG_FIELDS.filter((f) => !hasChoices(f.type))) {
      expect(f.choices, f.key).toBeUndefined();
    }
  });

  it("keeps the NACA score as a fixed list from 0 to 7", () => {
    const naca = catalogField("befund.naca");
    expect(naca?.fixedChoices).toBe(true);
    expect(naca?.choices?.map((c) => c.slice(0, 1))).toEqual([
      "0",
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
    ]);
  });

  it("offers no what3words field, as patient places stay away from third parties", () => {
    expect(
      CATALOG_FIELDS.some((f) => /w3w|what3words/i.test(f.key + f.label)),
    ).toBe(false);
  });

  it("finds fields and blocks by key", () => {
    expect(catalogField("personalien.vorname")?.label).toBe("Vorname");
    expect(catalogField("gibt.es-nicht")).toBeUndefined();
    expect(catalogBlock("xabcde")?.label).toBe("xABCDE");
    expect(catalogBlock("foto")).toBeUndefined();
  });

  it("names a declaration text for every declaration block", () => {
    const texts = CATALOG_BLOCKS.flatMap((b) => (b.text ? [b.text] : []));
    expect([...texts].sort()).toEqual([...DECLARATION_TEXTS].sort());
  });

  it("recognizes Protokollarten, custom field types and declaration texts", () => {
    expect(PROTOCOL_KINDS.every(isProtocolKind)).toBe(true);
    expect(isProtocolKind("sichtung")).toBe(false);
    expect(isCustomFieldType("memo")).toBe(true);
    expect(isCustomFieldType("person")).toBe(false);
    expect(isDeclarationText("einwilligung")).toBe(true);
    expect(isDeclarationText("impressum")).toBe(false);
  });
});
