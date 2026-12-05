import { describe, expect, it } from "vitest";
import {
  DEFAULT_DECLARATION_TEXTS,
  DEFAULT_TEMPLATES,
} from "@/patient-records/default-templates";
import type { TemplateContent } from "@/patient-records/template";
import type { Db } from "@/server/db/db";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  discardPatientRecordTemplateDraft,
  ensurePatientRecordTemplates,
  listPatientRecordTemplates,
  publishPatientRecordTemplate,
  readCurrentTemplateVersion,
  readPatientRecordSettings,
  readPatientRecordTemplate,
  readTemplateVersion,
  savePatientRecordTemplateDraft,
  savePatientRecordText,
  setPatientOrganization,
  setPatientStatistics,
} from "./templates";

const ORGANIZATION =
  "DRK-Kreisverband Ludwigsburg e.V. und seine angeschlossenen Einsatzeinheiten und Ortsvereine";

const withRunnerNumber = (content: TemplateContent): TemplateContent => ({
  sections: [
    ...content.sections,
    {
      id: "laeufer",
      title: "Läufer",
      items: [
        {
          kind: "custom",
          id: "eigen-laeufernummer",
          type: "text",
          label: "Läufernummer",
          required: false,
          choices: [],
        },
      ],
    },
  ],
});

const logTexts = async (db: Db) =>
  (await listSystemLogEntries(db)).map((e) => e.text);

describe("mitgelieferte Vorlagen", () => {
  it("publishes the shipped template of every Protokollart as Fassung 1", async () => {
    const db = await freshDb();
    expect(
      (await listPatientRecordTemplates(db)).map((t) => [
        t.kind,
        t.label,
        t.version,
        t.publishedBy,
        t.draftChanged,
      ]),
    ).toEqual([
      ["einfaches-ereignis", "Einfaches Ereignis", 1, "System", false],
      ["kleines-protokoll", "Kleines Protokoll", 1, "System", false],
      ["verzichtserklaerung", "Verzichtserklärung", 1, "System", false],
      ["patientenprotokoll", "Patientenprotokoll", 1, "System", false],
    ]);
    const version = await readCurrentTemplateVersion(db, "patientenprotokoll");
    expect(version.content).toEqual(DEFAULT_TEMPLATES.patientenprotokoll);
  });

  it("creates nothing twice, also when called in parallel", async () => {
    const db = await freshDb();
    await Promise.all([
      ensurePatientRecordTemplates(db),
      ensurePatientRecordTemplates(db),
    ]);
    await ensurePatientRecordTemplates(db);
    const { rows } = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM patient_record_template_versions",
    );
    expect(rows[0].n).toBe(4);
  });

  it("holds the declaration text with the Organisation in the Fassung", async () => {
    const db = await freshDb();
    const { snapshot } = await readCurrentTemplateVersion(
      db,
      "verzichtserklaerung",
    );
    expect(snapshot.organization).toBe(ORGANIZATION);
    expect(snapshot.texts).toEqual({
      verweigerung: {
        version: 1,
        body: DEFAULT_DECLARATION_TEXTS.verweigerung.replace(
          "{Organisation}",
          ORGANIZATION,
        ),
      },
    });
    expect(snapshot.statistics).toEqual({
      einsatzart: [],
      einsatzkriterien: [],
    });
  });

  it("holds the Statistik values in a Fassung that asks for them", async () => {
    const db = await freshDb();
    const { snapshot } = await readCurrentTemplateVersion(
      db,
      "kleines-protokoll",
    );
    expect(snapshot.statistics.einsatzart).toContain("Chirurgischer Notfall");
    expect(snapshot.statistics.einsatzkriterien).toContain(
      "Patient unter 18 Jahre",
    );
  });
});

describe("Entwurf und Veröffentlichen", () => {
  it("keeps the published Fassung while the draft changes", async () => {
    const db = await freshDb();
    const draft = withRunnerNumber(DEFAULT_TEMPLATES.patientenprotokoll);
    await savePatientRecordTemplateDraft(
      db,
      "patientenprotokoll",
      draft,
      "chef",
    );
    const detail = await readPatientRecordTemplate(db, "patientenprotokoll");
    expect(detail.draft).toEqual(draft);
    expect(detail.draftUpdatedBy).toBe("chef");
    expect(detail.draftChanged).toBe(true);
    expect(detail.version).toBe(1);
    expect(
      (await readCurrentTemplateVersion(db, "patientenprotokoll")).content,
    ).toEqual(DEFAULT_TEMPLATES.patientenprotokoll);
  });

  it("publishes the draft as the next Fassung and keeps the old one readable", async () => {
    const db = await freshDb();
    const first = await readCurrentTemplateVersion(db, "patientenprotokoll");
    const draft = withRunnerNumber(DEFAULT_TEMPLATES.patientenprotokoll);
    await savePatientRecordTemplateDraft(
      db,
      "patientenprotokoll",
      draft,
      "chef",
    );
    expect(
      await publishPatientRecordTemplate(db, "patientenprotokoll", "chef"),
    ).toBe(2);

    const detail = await readPatientRecordTemplate(db, "patientenprotokoll");
    expect(detail.draftChanged).toBe(false);
    expect(detail.versions.map((v) => [v.version, v.publishedBy])).toEqual([
      [2, "chef"],
      [1, "System"],
    ]);
    expect(
      (await readCurrentTemplateVersion(db, "patientenprotokoll")).content,
    ).toEqual(draft);
    expect((await readTemplateVersion(db, first.id))?.content).toEqual(
      DEFAULT_TEMPLATES.patientenprotokoll,
    );
    expect(await logTexts(db)).toContain(
      "Protokollvorlage „Patientenprotokoll“ als Fassung 2 veröffentlicht",
    );
  });

  it("refuses to publish an unchanged or an empty draft", async () => {
    const db = await freshDb();
    await expect(
      publishPatientRecordTemplate(db, "patientenprotokoll", "chef"),
    ).rejects.toThrow("Der Entwurf entspricht der veröffentlichten Fassung.");
    await savePatientRecordTemplateDraft(
      db,
      "patientenprotokoll",
      { sections: [{ id: "a", title: "Leer", items: [] }] },
      "chef",
    );
    await expect(
      publishPatientRecordTemplate(db, "patientenprotokoll", "chef"),
    ).rejects.toThrow(
      "Eine Vorlage ohne Feld lässt sich nicht veröffentlichen.",
    );
  });

  it("discards the draft back to the published Fassung", async () => {
    const db = await freshDb();
    await savePatientRecordTemplateDraft(
      db,
      "einfaches-ereignis",
      { sections: [] },
      "chef",
    );
    await discardPatientRecordTemplateDraft(db, "einfaches-ereignis", "chef");
    const detail = await readPatientRecordTemplate(db, "einfaches-ereignis");
    expect(detail.draft).toEqual(DEFAULT_TEMPLATES["einfaches-ereignis"]);
    expect(detail.draftChanged).toBe(false);
  });

  it("refuses an invalid draft and an unknown Protokollart", async () => {
    const db = await freshDb();
    await expect(
      savePatientRecordTemplateDraft(
        db,
        "patientenprotokoll",
        { sections: 1 },
        "chef",
      ),
    ).rejects.toThrow(ValidationError);
    await expect(
      savePatientRecordTemplateDraft(
        db,
        "sichtung" as never,
        { sections: [] },
        "chef",
      ),
    ).rejects.toThrow("Unbekannte Protokollart.");
    expect(
      await readTemplateVersion(db, "00000000-0000-4000-8000-000000000000"),
    ).toBeNull();
  });
});

describe("Einstellungen des Patientenprotokolls", () => {
  it("starts with the Kreisverband, the shipped texts and Statistik values", async () => {
    const db = await freshDb();
    const settings = await readPatientRecordSettings(db);
    expect(settings.organization).toBe(ORGANIZATION);
    expect(settings.texts.einwilligung).toMatchObject({
      version: 1,
      body: DEFAULT_DECLARATION_TEXTS.einwilligung,
      createdBy: "System",
    });
    expect(settings.statistics).toEqual({
      einsatzart: [
        "Beratung",
        "Betreuung",
        "Chirurgischer Notfall",
        "Internistischer Notfall",
        "Pädiatrischer Notfall",
      ],
      einsatzkriterien: [
        "Alkohol / Drogen",
        "Kein Patient aufgefunden",
        "Nachalarmierung RD / Notarzt",
        "Patient unter 18 Jahre",
      ],
    });
  });

  it("saves a declaration text as a new Fassung and republishes the templates that show it", async () => {
    const db = await freshDb();
    await savePatientRecordText(
      db,
      "verweigerung",
      " Neuer Text von {Organisation}. ",
      "chef",
    );
    await savePatientRecordText(
      db,
      "verweigerung",
      "Neuer Text von {Organisation}.",
      "chef",
    );
    const settings = await readPatientRecordSettings(db);
    expect(settings.texts.verweigerung).toMatchObject({
      version: 2,
      body: "Neuer Text von {Organisation}.",
      createdBy: "chef",
    });
    const templates = await listPatientRecordTemplates(db);
    expect(templates.map((t) => [t.kind, t.version])).toEqual([
      ["einfaches-ereignis", 1],
      ["kleines-protokoll", 1],
      ["verzichtserklaerung", 2],
      ["patientenprotokoll", 2],
    ]);
    const { snapshot, content } = await readCurrentTemplateVersion(
      db,
      "verzichtserklaerung",
    );
    expect(snapshot.texts.verweigerung).toEqual({
      version: 2,
      body: `Neuer Text von ${ORGANIZATION}.`,
    });
    expect(content).toEqual(DEFAULT_TEMPLATES.verzichtserklaerung);
    expect(await logTexts(db)).toEqual(
      expect.arrayContaining([
        "Erklärungstext „Verweigerungserklärung“ als Fassung 2 gespeichert",
        "Protokollvorlage „Verzichtserklärung“ als Fassung 2 veröffentlicht (neuer Erklärungstext „Verweigerungserklärung“)",
      ]),
    );
  });

  it("republishes only the published content, not a pending draft", async () => {
    const db = await freshDb();
    const draft = withRunnerNumber(DEFAULT_TEMPLATES.patientenprotokoll);
    await savePatientRecordTemplateDraft(
      db,
      "patientenprotokoll",
      draft,
      "chef",
    );
    await savePatientRecordText(db, "verweigerung", "Anders.", "chef");
    const current = await readCurrentTemplateVersion(db, "patientenprotokoll");
    expect(current.version).toBe(2);
    expect(current.content).toEqual(DEFAULT_TEMPLATES.patientenprotokoll);
    expect(
      (await readPatientRecordTemplate(db, "patientenprotokoll")).draft,
    ).toEqual(draft);
  });

  it("changes the Organisation and republishes every template", async () => {
    const db = await freshDb();
    await setPatientOrganization(
      db,
      "  DRK Ortsverein Steinheim/Murr ",
      "chef",
    );
    await setPatientOrganization(db, "DRK Ortsverein Steinheim/Murr", "chef");
    expect((await readPatientRecordSettings(db)).organization).toBe(
      "DRK Ortsverein Steinheim/Murr",
    );
    const current = await readCurrentTemplateVersion(db, "verzichtserklaerung");
    expect(current.version).toBe(2);
    expect(current.snapshot.texts.verweigerung?.body).toContain(
      "DRK Ortsverein Steinheim/Murr",
    );
    expect(
      (await listPatientRecordTemplates(db)).every((t) => t.version === 2),
    ).toBe(true);
    expect(
      (await logTexts(db)).filter((t) => t.startsWith("Einstellung")),
    ).toEqual([
      "Einstellung „Organisation im Patientenprotokoll“ auf „DRK Ortsverein Steinheim/Murr“ gesetzt",
    ]);
  });

  it("refuses an empty or overlong Organisation and text", async () => {
    const db = await freshDb();
    await expect(setPatientOrganization(db, " ", "chef")).rejects.toThrow(
      "Die Organisation braucht einen Namen.",
    );
    await expect(
      setPatientOrganization(db, "x".repeat(201), "chef"),
    ).rejects.toThrow(
      "Der Name der Organisation darf höchstens 200 Zeichen lang sein.",
    );
    await expect(
      savePatientRecordText(db, "einwilligung", "", "chef"),
    ).rejects.toThrow("Der Erklärungstext darf nicht leer sein.");
    await expect(
      savePatientRecordText(db, "einwilligung", "x".repeat(4001), "chef"),
    ).rejects.toThrow(
      "Der Erklärungstext darf höchstens 4.000 Zeichen lang sein.",
    );
    await expect(
      savePatientRecordText(db, "impressum" as never, "Text", "chef"),
    ).rejects.toThrow("Unbekannter Erklärungstext.");
  });

  it("changes the Statistik values and republishes the templates that ask for them", async () => {
    const db = await freshDb();
    const statistics = {
      einsatzart: ["Beratung", "Notfall"],
      einsatzkriterien: [" Läufer "],
    };
    await setPatientStatistics(db, statistics, "chef");
    await setPatientStatistics(db, statistics, "chef");
    expect((await readPatientRecordSettings(db)).statistics).toEqual({
      einsatzart: ["Beratung", "Notfall"],
      einsatzkriterien: ["Läufer"],
    });
    expect(
      (await listPatientRecordTemplates(db)).map((t) => [t.kind, t.version]),
    ).toEqual([
      ["einfaches-ereignis", 1],
      ["kleines-protokoll", 2],
      ["verzichtserklaerung", 1],
      ["patientenprotokoll", 2],
    ]);
    expect(
      (await logTexts(db)).filter((t) => t.startsWith("Statistik")),
    ).toEqual(["Statistikwerte des Patientenprotokolls geändert"]);
  });

  it("refuses Statistik values that are empty, doubled or no list", async () => {
    const db = await freshDb();
    const set = (statistics: unknown) =>
      setPatientStatistics(db, statistics, "chef");
    await expect(set(null)).rejects.toThrow("Ungültige Statistikwerte.");
    await expect(
      set({ einsatzart: "x", einsatzkriterien: [] }),
    ).rejects.toThrow("Einsatzart: Ungültige Werte.");
    await expect(
      set({ einsatzart: [], einsatzkriterien: ["a"] }),
    ).rejects.toThrow("Einsatzart braucht mindestens einen Wert.");
    await expect(
      set({ einsatzart: ["a", "a"], einsatzkriterien: ["a"] }),
    ).rejects.toThrow("Einsatzart: „a“ steht doppelt.");
    await expect(
      set({ einsatzart: ["a"], einsatzkriterien: [" "] }),
    ).rejects.toThrow("Einsatzkriterien: Ein Wert ist leer.");
  });
});
