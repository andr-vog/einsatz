import {
  CATALOG_BLOCKS,
  catalogField,
  type DeclarationText,
  type ProtocolKind,
} from "./field-catalog";
import {
  ORGANIZATION_PLACEHOLDER,
  type TemplateContent,
  type TemplateItem,
  type TemplateSection,
} from "./template";

/**
 * Die mitgelieferten Vorlagen nach Andreas' Vorlage vom 05.12.2026 (Quelle C
 * im Anhang zu Spezifikation 20), für alle vier Protokollarten. Nicht
 * übernommen: Foto-Upload (Entscheidung 22) sowie Einwilligung zur
 * Weitergabe und Patientenaufklärung (Entscheidung 27); beide Bausteine kann
 * der Admin einfügen.
 */

const f = (key: string, label?: string): TemplateItem => {
  const known = catalogField(key);
  if (!known) throw new Error(`Unbekanntes Katalogfeld „${key}“.`);
  return {
    kind: "field",
    key,
    label: label ?? known.label,
    required: false,
    extraChoices: [],
  };
};

const b = (key: string, label?: string): TemplateItem => {
  const known = CATALOG_BLOCKS.find((block) => block.key === key);
  if (!known) throw new Error(`Unbekannter Baustein „${key}“.`);
  return { kind: "block", key, label: label ?? known.label };
};

const section = (
  id: string,
  title: string,
  items: TemplateItem[],
): TemplateSection => ({ id, title, items });

const PERSONALIEN = [
  "personalien.geschlecht",
  "personalien.vorname",
  "personalien.nachname",
  "personalien.strasse",
  "personalien.plz-ort",
  "personalien.land",
  "personalien.geburtsdatum",
  "personalien.telefon",
  "personalien.angehoerige",
];

const UNTERSCHRIFTEN_PERSONAL = [
  f("personal.personal-1"),
  f("personal.unterschrift-1", "Unterschrift"),
  f("personal.personal-2"),
  f("personal.unterschrift-2", "Unterschrift"),
];

const STATISTIK = section("statistik", "Statistik", [
  f("statistik.einsatzart"),
  f("statistik.einsatzkriterien"),
]);

const MATERIAL = section("material", "Verwendetes Material", [
  f("weitere.material"),
]);

export const DEFAULT_TEMPLATES: Record<ProtocolKind, TemplateContent> = {
  "einfaches-ereignis": {
    sections: [
      section("betreuung", "Angaben zur Betreuung", [
        f("einsatz.behandelnde-person"),
        f("zeiten.erstkontakt", "Zeit-Eintritt"),
        f("personalien.vertraulich"),
      ]),
      section("ereignis", "Ereignis-Text", [
        f("befund.notfallsituation", "Ereignis-Text"),
      ]),
    ],
  },

  "kleines-protokoll": {
    sections: [
      section("personalien", "Personalien", [
        ...PERSONALIEN.map((key) => f(key)),
        f("personalien.pls-nummer"),
        f("personalien.vertraulich"),
      ]),
      section("betreuung", "Angaben zur Betreuung", [
        f("einsatz.behandlungs-ort"),
        f("einsatz.behandelnde-person"),
        f("zeiten.erstkontakt", "Zeit-Eintritt"),
        f("zeiten.uebergabe", "Zeit-Entlassung"),
        f("uebergabe.entlassung"),
      ]),
      section("verletzung", "Art der Verletzung", [f("befund.art-verletzung")]),
      section("hilfeleistung", "Art der Hilfeleistung", [
        f("befund.art-hilfeleistung"),
      ]),
      section("unterschriften", "Unterschriften", UNTERSCHRIFTEN_PERSONAL),
      STATISTIK,
      MATERIAL,
    ],
  },

  verzichtserklaerung: {
    sections: [
      section("personalien", "Personalien", [
        f("personalien.vorname"),
        f("personalien.nachname"),
        f("personalien.strasse"),
        f("personalien.plz-ort"),
        f("personalien.geburtsdatum"),
      ]),
      section("datum", "Angaben zum Datum", [f("verzicht.zeitpunkt", "Zeit")]),
      section("beurteilung", "Beurteilung", [
        f("befund.verdachtsdiagnose", "Beurteilung"),
      ]),
      section("verweigert", "Verweigerte Maßnahmen", [
        f("verzicht.verweigert"),
        f("verzicht.bemerkungen"),
      ]),
      section("unterschrift-patient", "Unterschrift Patient", [
        b("verweigerung", "Unterschrift Patient"),
      ]),
      section(
        "unterschrift-betreuung",
        "Unterschrift Betreuung",
        UNTERSCHRIFTEN_PERSONAL,
      ),
    ],
  },

  patientenprotokoll: {
    sections: [
      section("personalien", "Personalien", [
        ...PERSONALIEN.map((key) => f(key)),
        f("personalien.personalnummer"),
        f("personalien.pls-nummer"),
        f("personalien.krankenversicherung"),
        f("personalien.versichertennummer"),
        f("personalien.vertraulich"),
      ]),
      section("einsatz", "Einsatzinformationen", [
        f("einsatz.organisation"),
        f("einsatz.einsatz"),
        f("einsatz.externe-nummer"),
        f("einsatz.behandelnde-person"),
        f("einsatz.team"),
        f("einsatz.stichwort"),
        f("einsatz.meldung"),
        f("einsatz.meldende-person"),
        f("einsatz.ereignis-ort"),
        f("einsatz.adresse"),
        f("einsatz.koordinaten"),
        f("einsatz.behandlungs-ort"),
        f("einsatz.fahrzeug"),
      ]),
      section("zeiten", "Zeiten", [
        f("zeiten.alarmierung"),
        f("zeiten.benachrichtigung"),
        f("zeiten.ausruecken-trupp"),
        f("zeiten.erstkontakt"),
        f("zeiten.alarmierung-extern"),
        f("zeiten.alarmierte-kraefte"),
        f("zeiten.eintreffen-kraefte"),
        f("zeiten.uebergabe"),
        f("zeiten.abruecken-kraefte"),
        f("zeiten.abruecken-trupp"),
        f("zeiten.eintreffen-stuetzpunkt"),
        f("zeiten.einsatzende"),
      ]),
      section("skizze", "Patient-Skizze", [b("koerperskizze")]),
      section(
        "notfallsituation",
        "Notfallsituation: Wo? Wer? Wann? Was? Weiteres?",
        [f("befund.notfallsituation")],
      ),
      section("abcde", "ABCDE", [b("xabcde")]),
      section("befunde", "Befunde / Verdachtsdiagnose / Differentialdiagnose", [
        f("befund.verdachtsdiagnose"),
      ]),
      section("sampler", "SAMPLER", [b("sampler")]),
      section("messwerte", "Messwerte / Überwachung", [b("messwerte")]),
      section("massnahmen", "Maßnahmen", [b("massnahmen")]),
      section("uebergabe", "Übergabe & Entlassung Patient", [
        f("uebergabe.zustand"),
        f("uebergabe.entlassung"),
        f("uebergabe.uebergeben-an"),
        f("uebergabe.funkrufname"),
        f("uebergabe.transportziel"),
        f("uebergabe.bemerkungen"),
        f("uebergabe.unterschrift-transport"),
        f("uebergabe.unterschrift-personal"),
      ]),
      section("naca", "NACA-Score", [f("befund.naca")]),
      section("wertsachen", "Wertsachen", [f("weitere.wertsachen")]),
      section("verweigerung", "Verweigerungserklärung", [
        f("verzicht.verweigert", "Verweigerte Maßnahme"),
        f("verzicht.bemerkungen"),
        f("verzicht.zeitpunkt"),
        b("verweigerung", "Unterschrift"),
        ...UNTERSCHRIFTEN_PERSONAL,
      ]),
      STATISTIK,
      MATERIAL,
    ],
  },
};

/**
 * Die mitgelieferten Erklärungstexte: eigene Formulierungen, nicht aus der
 * Vorlage übernommen; der Datenschutzbeauftragte prüft den Wortlaut.
 * `{Organisation}` wird durch den Organisationsnamen ersetzt.
 */
export const DEFAULT_DECLARATION_TEXTS: Record<DeclarationText, string> = {
  verweigerung: `Ich wurde von den Einsatzkräften von ${ORGANIZATION_PLACEHOLDER} über meinen Zustand, die empfohlenen Maßnahmen und die möglichen Folgen einer Ablehnung aufgeklärt. Ich habe das verstanden und lehne die genannten Maßnahmen aus eigenem Entschluss ab. Die Verantwortung für die Folgen meiner Entscheidung trage ich selbst.`,
  einwilligung: `Ich bin damit einverstanden, dass ${ORGANIZATION_PLACEHOLDER} meine Personalien und die erhobenen medizinischen Daten an die Stelle weitergibt, die mich weiterbehandelt (zum Beispiel Rettungsdienst oder Krankenhaus). Das Protokoll wird 10 Jahre aufbewahrt. Ich kann diese Einwilligung jederzeit für die Zukunft widerrufen.`,
  aufklaerung: `Ich wurde von den Einsatzkräften von ${ORGANIZATION_PLACEHOLDER} über meinen Zustand und die möglichen Folgen aufgeklärt. Wenn sich meine Beschwerden verschlimmern oder neue auftreten, suche ich umgehend einen Arzt auf oder wähle den Notruf 112.`,
};
