import { describe, expect, it } from "vitest";
import { assertTemplateContent } from "@/server/patient-records/template-content";
import {
  DEFAULT_DECLARATION_TEXTS,
  DEFAULT_TEMPLATES,
} from "./default-templates";
import { PROTOCOL_KINDS } from "./field-catalog";
import type { TemplateContent } from "./template";

const keys = (content: TemplateContent) =>
  content.sections.flatMap((s) =>
    s.items.map((i) => (i.kind === "custom" ? i.id : `${i.kind}:${i.key}`)),
  );

describe("mitgelieferte Vorlagen", () => {
  it("ships a valid template for every Protokollart", () => {
    for (const kind of PROTOCOL_KINDS) {
      expect(assertTemplateContent(DEFAULT_TEMPLATES[kind]), kind).toEqual(
        DEFAULT_TEMPLATES[kind],
      );
    }
  });

  it("follows Andreas' Vorlage for the Patientenprotokoll, section by section", () => {
    expect(
      DEFAULT_TEMPLATES.patientenprotokoll.sections.map((s) => s.title),
    ).toEqual([
      "Personalien",
      "Einsatzinformationen",
      "Zeiten",
      "Patient-Skizze",
      "Notfallsituation: Wo? Wer? Wann? Was? Weiteres?",
      "ABCDE",
      "Befunde / Verdachtsdiagnose / Differentialdiagnose",
      "SAMPLER",
      "Messwerte / Überwachung",
      "Maßnahmen",
      "Übergabe & Entlassung Patient",
      "NACA-Score",
      "Wertsachen",
      "Verweigerungserklärung",
      "Statistik",
      "Verwendetes Material",
    ]);
  });

  it("leaves out Einwilligung and Patientenaufklärung (Entscheidung 27)", () => {
    for (const kind of PROTOCOL_KINDS) {
      const all = keys(DEFAULT_TEMPLATES[kind]);
      expect(all).not.toContain("block:einwilligung");
      expect(all).not.toContain("block:aufklaerung");
    }
  });

  it("lets the Verzichtserklärung be signed by the patient", () => {
    expect(keys(DEFAULT_TEMPLATES.verzichtserklaerung)).toContain(
      "block:verweigerung",
    );
  });

  it("keeps the Einfaches Ereignis free of Personalien", () => {
    expect(
      keys(DEFAULT_TEMPLATES["einfaches-ereignis"]).filter(
        (k) =>
          k.startsWith("field:personalien.") &&
          k !== "field:personalien.vertraulich",
      ),
    ).toEqual([]);
  });

  it("names the Organisation in every declaration text by placeholder", () => {
    for (const body of Object.values(DEFAULT_DECLARATION_TEXTS)) {
      expect(body).toContain("{Organisation}");
    }
  });
});
