import { describe, expect, it } from "vitest";
import {
  DEFAULT_FRAME_PATIENT_SETTINGS,
  EXTRA_SECTION,
  extraFieldsFor,
  type FrameExtraField,
  offeredKinds,
  withExtraFields,
} from "./frame-settings";
import type { TemplateContent } from "./template";

const laeufer: FrameExtraField = {
  kind: "custom",
  id: "eigen-re-laeufer",
  type: "text",
  label: "Läufernummer",
  required: true,
  choices: [],
  kinds: ["kleines-protokoll", "patientenprotokoll"],
};

const content: TemplateContent = {
  sections: [
    {
      id: "personalien",
      title: "Personalien",
      items: [
        {
          kind: "field",
          key: "personalien.vorname",
          label: "Vorname",
          required: false,
          extraChoices: [],
        },
      ],
    },
  ],
};

describe("offeredKinds", () => {
  it("bietet ohne Konfiguration alle vier Protokollarten an", () => {
    expect(offeredKinds(DEFAULT_FRAME_PATIENT_SETTINGS)).toEqual([
      "einfaches-ereignis",
      "kleines-protokoll",
      "verzichtserklaerung",
      "patientenprotokoll",
    ]);
  });

  it("lässt abgeschaltete Protokollarten weg", () => {
    expect(
      offeredKinds({
        disabledKinds: ["verzichtserklaerung", "einfaches-ereignis"],
        extraFields: [],
      }),
    ).toEqual(["kleines-protokoll", "patientenprotokoll"]);
  });
});

describe("extraFieldsFor", () => {
  const settings = { disabledKinds: [], extraFields: [laeufer] };

  it("gibt die Ergänzungen der Protokollart ohne die Arten zurück", () => {
    const [{ kinds: _kinds, ...item }] = [laeufer];
    expect(extraFieldsFor(settings, "patientenprotokoll")).toEqual([item]);
  });

  it("lässt Ergänzungen anderer Protokollarten weg", () => {
    expect(extraFieldsFor(settings, "einfaches-ereignis")).toEqual([]);
  });
});

describe("withExtraFields", () => {
  const [item] = extraFieldsFor(
    { disabledKinds: [], extraFields: [laeufer] },
    "patientenprotokoll",
  );

  it("stellt die Ergänzungen in einem eigenen Abschnitt voran", () => {
    expect(withExtraFields(content, [item]).sections).toEqual([
      { ...EXTRA_SECTION, items: [item] },
      ...content.sections,
    ]);
  });

  it("lässt den Inhalt ohne Ergänzungen unverändert", () => {
    expect(withExtraFields(content, [])).toBe(content);
  });

  it("lässt eine Ergänzung weg, deren Kennung die Vorlage schon hat", () => {
    const taken: TemplateContent = {
      sections: [{ id: "a", title: "A", items: [item] }],
    };
    expect(withExtraFields(taken, [item])).toBe(taken);
  });
});
