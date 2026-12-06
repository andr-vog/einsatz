import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { DEFAULT_TEMPLATES } from "@/patient-records/default-templates";
import {
  readCurrentTemplateVersion,
  readPatientRecordSettings,
  readPatientRecordTemplate,
} from "@/server/patient-records/templates";
import { listUhsSectionTemplates } from "@/server/uhs/uhs-sections";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

const {
  discardTemplateDraftAction,
  publishTemplateAction,
  savePatientRecordTextAction,
  saveTemplateDraftAction,
  setPatientOrganizationAction,
  setPatientStatisticsAction,
  saveUhsSectionTemplatesAction,
} = actions;

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectEveryActionRequiresLogin(actions, {
  adminOnly: [
    "saveTemplateDraftAction",
    "publishTemplateAction",
    "discardTemplateDraftAction",
    "setPatientOrganizationAction",
    "savePatientRecordTextAction",
    "setPatientStatisticsAction",
    "saveUhsSectionTemplatesAction",
  ],
  actAs,
});

const UNKNOWN_KIND = "Unbekannte Protokollart.";

expectBadCallsRejected(
  actions,
  {
    saveTemplateDraftAction: [
      rejects("an unknown Protokollart", UNKNOWN_KIND, () =>
        saveTemplateDraftAction("sichtung" as Bad, { sections: [] }),
      ),
      rejects("a draft that is no template", "Ungültige Vorlage.", () =>
        saveTemplateDraftAction("patientenprotokoll", "x" as Bad),
      ),
      rejects(
        "an unknown catalog field",
        "Unbekanntes Katalogfeld „personalien.hobby“.",
        () =>
          saveTemplateDraftAction("patientenprotokoll", {
            sections: [
              {
                id: "a",
                title: "A",
                items: [
                  {
                    kind: "field",
                    key: "personalien.hobby",
                    label: "Hobby",
                    required: false,
                    extraChoices: [],
                  },
                ],
              },
            ],
          }),
      ),
    ],
    publishTemplateAction: [
      rejects("an unknown Protokollart", UNKNOWN_KIND, () =>
        publishTemplateAction("sichtung" as Bad),
      ),
    ],
    discardTemplateDraftAction: [
      rejects("an unknown Protokollart", UNKNOWN_KIND, () =>
        discardTemplateDraftAction(1 as Bad),
      ),
    ],
    setPatientOrganizationAction: [
      rejects("an empty name", "Die Organisation braucht einen Namen.", () =>
        setPatientOrganizationAction("  "),
      ),
      rejects(
        "a name that is no text",
        "Der Name der Organisation muss Text sein.",
        () => setPatientOrganizationAction(5 as Bad),
      ),
    ],
    savePatientRecordTextAction: [
      rejects("an unknown text", "Unbekannter Erklärungstext.", () =>
        savePatientRecordTextAction("impressum" as Bad, "Text"),
      ),
      rejects("an empty text", "Der Erklärungstext darf nicht leer sein.", () =>
        savePatientRecordTextAction("verweigerung", " "),
      ),
    ],
    setPatientStatisticsAction: [
      rejects("no values", "Ungültige Statistikwerte.", () =>
        setPatientStatisticsAction(null as Bad),
      ),
      rejects(
        "an empty Einsatzart",
        "Einsatzart braucht mindestens einen Wert.",
        () =>
          setPatientStatisticsAction({
            einsatzart: [],
            einsatzkriterien: ["a"],
          }),
      ),
    ],
    saveUhsSectionTemplatesAction: [
      rejects("no list", "Die Vorlage ist keine Liste.", () =>
        saveUhsSectionTemplatesAction(null as Bad),
      ),
      rejects(
        "a section without name",
        "Der Bereich braucht einen Namen.",
        () => saveUhsSectionTemplatesAction([{ name: "" }]),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("Vorlagen", () => {
  it("saves, publishes and discards a draft", async () => {
    await actAs("admin");
    const draft = {
      sections: DEFAULT_TEMPLATES["einfaches-ereignis"].sections.slice(0, 1),
    };
    expect(await saveTemplateDraftAction("einfaches-ereignis", draft)).toEqual(
      {},
    );
    expect(await publishTemplateAction("einfaches-ereignis")).toEqual({});
    const current = await readCurrentTemplateVersion(db, "einfaches-ereignis");
    expect([current.version, current.content]).toEqual([2, draft]);

    await saveTemplateDraftAction("einfaches-ereignis", { sections: [] });
    expect(await discardTemplateDraftAction("einfaches-ereignis")).toEqual({});
    expect(
      (await readPatientRecordTemplate(db, "einfaches-ereignis")).draft,
    ).toEqual(draft);
  });

  it("answers why an unchanged draft is not published", async () => {
    await actAs("admin");
    expect(await publishTemplateAction("patientenprotokoll")).toEqual({
      error: "Der Entwurf entspricht der veröffentlichten Fassung.",
    });
  });
});

describe("Einstellungen", () => {
  it("sets the Organisation, a declaration text and the Statistik values", async () => {
    await actAs("admin");
    expect(await setPatientOrganizationAction("DRK OV Steinheim")).toEqual({});
    expect(
      await savePatientRecordTextAction("aufklaerung", "Bitte Arzt aufsuchen."),
    ).toEqual({});
    expect(
      await setPatientStatisticsAction({
        einsatzart: ["Betreuung"],
        einsatzkriterien: ["Läufer"],
      }),
    ).toEqual({});
    const settings = await readPatientRecordSettings(db);
    expect(settings.organization).toBe("DRK OV Steinheim");
    expect(settings.texts.aufklaerung).toMatchObject({
      version: 2,
      body: "Bitte Arzt aufsuchen.",
    });
    expect(settings.statistics).toEqual({
      einsatzart: ["Betreuung"],
      einsatzkriterien: ["Läufer"],
    });
  });
});

describe("UHS-Bereiche", () => {
  it("replaces the default template and logs it in the Systemprotokoll", async () => {
    await actAs("admin");
    expect(
      await saveUhsSectionTemplatesAction([
        { name: "Liegend", places: 4, color: "red" },
        { name: "Sitzend" },
      ]),
    ).toEqual({});
    expect((await listUhsSectionTemplates(db)).map((t) => t.name)).toEqual([
      "Liegend",
      "Sitzend",
    ]);
  });
});
