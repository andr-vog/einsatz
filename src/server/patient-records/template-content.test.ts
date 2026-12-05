import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/validation";
import { assertTemplateContent, hasAnyItem } from "./template-content";

const field = (key: string, more: Record<string, unknown> = {}) => ({
  kind: "field",
  key,
  label: "Feld",
  required: false,
  extraChoices: [],
  ...more,
});

const custom = (more: Record<string, unknown> = {}) => ({
  kind: "custom",
  id: "eigen-laeufer",
  type: "text",
  label: "Läufernummer",
  required: false,
  choices: [],
  ...more,
});

const one = (...items: unknown[]) => ({
  sections: [{ id: "a", title: "Abschnitt", items }],
});

const rejects = (raw: unknown, message: string | RegExp) => {
  expect(() => assertTemplateContent(raw)).toThrow(ValidationError);
  expect(() => assertTemplateContent(raw)).toThrow(message);
};

describe("assertTemplateContent", () => {
  it("accepts catalog fields, custom fields and blocks, and trims labels", () => {
    expect(
      assertTemplateContent({
        sections: [
          {
            id: "a",
            title: "  Personalien ",
            items: [
              field("personalien.vorname", {
                label: " Vorname ",
                required: true,
                extra: 1,
              }),
              custom(),
              { kind: "block", key: "xabcde", label: "ABCDE" },
            ],
          },
        ],
      }),
    ).toEqual({
      sections: [
        {
          id: "a",
          title: "Personalien",
          items: [
            {
              kind: "field",
              key: "personalien.vorname",
              label: "Vorname",
              required: true,
              extraChoices: [],
            },
            {
              kind: "custom",
              id: "eigen-laeufer",
              type: "text",
              label: "Läufernummer",
              required: false,
              choices: [],
            },
            { kind: "block", key: "xabcde", label: "ABCDE" },
          ],
        },
      ],
    });
  });

  it("refuses what is no template", () => {
    rejects(null, "Ungültige Vorlage.");
    rejects({ sections: "x" }, "Ungültige Vorlage.");
    rejects({ sections: [1] }, "Ungültiger Abschnitt.");
    rejects(one(1), "Ungültiges Feld.");
    rejects(one({ kind: "foto" }), "Ungültiges Feld.");
  });

  it("refuses unknown catalog fields and blocks", () => {
    rejects(
      one(field("personalien.lieblingsfarbe")),
      "Unbekanntes Katalogfeld „personalien.lieblingsfarbe“.",
    );
    rejects(
      one({ kind: "block", key: "foto", label: "Foto" }),
      "Unbekannter Baustein „foto“.",
    );
  });

  it("refuses a catalog field, a block or a custom field twice", () => {
    rejects(
      {
        sections: [
          { id: "a", title: "A", items: [field("personalien.vorname")] },
          { id: "b", title: "B", items: [field("personalien.vorname")] },
        ],
      },
      "Feld „Vorname“ steht mehrfach in der Vorlage.",
    );
    const block = { kind: "block", key: "sampler", label: "S" };
    rejects(
      one(block, block),
      "Baustein „SAMPLER“ steht mehrfach in der Vorlage.",
    );
    rejects(
      one(custom(), custom()),
      "Ein eigenes Feld steht mehrfach in der Vorlage.",
    );
  });

  it("refuses sections with a bad or repeated id or no title", () => {
    rejects(
      { sections: [{ id: "A B", title: "x", items: [] }] },
      "Ungültige Kennung eines Abschnitts.",
    );
    rejects(
      {
        sections: [
          { id: "a", title: "x", items: [] },
          { id: "a", title: "y", items: [] },
        ],
      },
      "Ein Abschnitt steht mehrfach in der Vorlage.",
    );
    rejects(
      { sections: [{ id: "a", title: " ", items: [] }] },
      "Ein Abschnitt braucht eine Beschriftung.",
    );
  });

  it("refuses empty and overlong labels", () => {
    rejects(
      one(field("personalien.vorname", { label: "" })),
      "Feld „Vorname“ braucht eine Beschriftung.",
    );
    rejects(
      one(field("personalien.vorname", { label: "x".repeat(121) })),
      /länger als 120 Zeichen/,
    );
  });

  it("adds choices to an open catalog field but not twice or to a built-in one", () => {
    expect(
      assertTemplateContent(
        one(
          field("uebergabe.transportziel", {
            extraChoices: [" Klinikum Ludwigsburg "],
          }),
        ),
      ).sections[0].items[0],
    ).toMatchObject({ extraChoices: ["Klinikum Ludwigsburg"] });
    rejects(
      one(field("uebergabe.zustand", { extraChoices: ["verbessert"] })),
      "Feld „Zustand bei Entlassung“: Der Auswahlwert „verbessert“ steht doppelt.",
    );
  });

  it("refuses extra choices for fixed, shared and non-choice fields", () => {
    rejects(
      one(field("befund.naca", { extraChoices: ["8"] })),
      "Feld „NACA-Score“ lässt sich nicht um Auswahlwerte ergänzen.",
    );
    rejects(
      one(field("statistik.einsatzart", { extraChoices: ["Sonstiges"] })),
      /lässt sich nicht um Auswahlwerte ergänzen/,
    );
    rejects(
      one(field("personalien.vorname", { extraChoices: ["Max"] })),
      /lässt sich nicht um Auswahlwerte ergänzen/,
    );
  });

  it("checks custom fields: id, type and choices", () => {
    rejects(
      one(custom({ id: "personalien.vorname" })),
      "Ungültige Kennung eines eigenen Felds.",
    );
    rejects(
      one(custom({ type: "person" })),
      "Eigenes Feld „Läufernummer“: Unbekannter Feldtyp.",
    );
    rejects(
      one(custom({ type: "choice" })),
      "Eigenes Feld „Läufernummer“ braucht mindestens einen Auswahlwert.",
    );
    rejects(
      one(custom({ choices: ["a"] })),
      "Eigenes Feld „Läufernummer“ hat keine Auswahlwerte.",
    );
    rejects(
      one(custom({ type: "multi", choices: ["a", "a"] })),
      /„a“ steht doppelt/,
    );
    expect(
      assertTemplateContent(one(custom({ type: "multi", choices: ["a", "b"] })))
        .sections[0].items[0],
    ).toMatchObject({ choices: ["a", "b"] });
  });

  it("refuses a required flag that is no boolean", () => {
    rejects(
      one(field("personalien.vorname", { required: "ja" })),
      "Feld „Vorname“: „Pflicht“ muss ja oder nein sein.",
    );
  });

  it("caps sections, items and choices", () => {
    rejects(
      {
        sections: Array.from({ length: 41 }, (_, i) => ({
          id: `s${i}`,
          title: "x",
          items: [],
        })),
      },
      /höchstens 40 Abschnitte/,
    );
    rejects(
      one(
        ...Array.from({ length: 81 }, (_, i) => custom({ id: `eigen-${i}` })),
      ),
      /Höchstens 80 Felder/,
    );
    rejects(
      one(
        custom({
          type: "choice",
          choices: Array.from({ length: 61 }, (_, i) => `w${i}`),
        }),
      ),
      /Höchstens 60 Auswahlwerte/,
    );
  });
});

describe("hasAnyItem", () => {
  it("is false for a template without any field", () => {
    expect(hasAnyItem({ sections: [] })).toBe(false);
    expect(hasAnyItem({ sections: [{ id: "a", title: "A", items: [] }] })).toBe(
      false,
    );
    expect(hasAnyItem(assertTemplateContent(one(custom())))).toBe(true);
  });
});
