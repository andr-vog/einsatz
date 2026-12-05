/**
 * Der feste Feldkatalog des Patientenprotokolls (Spezifikation 20, Anhang
 * „Gemeinsames Kernmodell“). Jedes Katalogfeld hat eine feste Bedeutung und
 * einen festen Schlüssel, unter dem sein Wert im Protokoll liegt; eine
 * Protokollvorlage wählt daraus aus, ordnet, benennt um und ergänzt
 * Auswahlwerte. Fachlogik (xABCDE, SAMPLER, Messwerttabelle …) steckt in
 * festen Bausteinen, die eine Vorlage nur einfügt.
 *
 * Schlüssel bleiben für immer: Ein Protokoll hält seine Werte unter ihnen,
 * auch über Vorlagenfassungen hinweg. Neue Felder kommen nur dazu.
 */

/** Die Protokollarten (Entscheidung 20); alle teilen die laufende Nummer. */
export const PROTOCOL_KINDS = [
  "einfaches-ereignis",
  "kleines-protokoll",
  "verzichtserklaerung",
  "patientenprotokoll",
] as const;

export type ProtocolKind = (typeof PROTOCOL_KINDS)[number];

export const PROTOCOL_KIND_LABELS: Record<ProtocolKind, string> = {
  "einfaches-ereignis": "Einfaches Ereignis",
  "kleines-protokoll": "Kleines Protokoll",
  verzichtserklaerung: "Verzichtserklärung",
  patientenprotokoll: "Patientenprotokoll",
};

export function isProtocolKind(value: unknown): value is ProtocolKind {
  return (PROTOCOL_KINDS as readonly unknown[]).includes(value);
}

/**
 * Die Grundtypen eines Felds. `person` ist eine Auswahl aus dem eingesetzten
 * Personal mit Freitext, `place` ein Ort mit Gerätestandort und Freitext,
 * ohne Ortssuche bei Dritten (Entscheidung 17).
 */
export const FIELD_TYPES = [
  "text",
  "memo",
  "choice",
  "multi",
  "number",
  "date",
  "datetime",
  "bool",
  "signature",
  "person",
  "place",
] as const;

export type FieldType = (typeof FIELD_TYPES)[number];

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Text",
  memo: "Mehrzeilig",
  choice: "Auswahl",
  multi: "Mehrfachauswahl",
  number: "Zahl",
  date: "Datum",
  datetime: "Zeitpunkt",
  bool: "Ja/Nein",
  signature: "Unterschrift",
  person: "Personal",
  place: "Ort",
};

/** Die Grundtypen eigener Felder (Entscheidung 21). */
export const CUSTOM_FIELD_TYPES = [
  "text",
  "memo",
  "choice",
  "multi",
  "number",
  "datetime",
  "bool",
  "signature",
] as const satisfies readonly FieldType[];

export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

export function isCustomFieldType(value: unknown): value is CustomFieldType {
  return (CUSTOM_FIELD_TYPES as readonly unknown[]).includes(value);
}

/** Ob ein Feld dieses Typs Auswahlwerte hat. */
export function hasChoices(type: FieldType): boolean {
  return type === "choice" || type === "multi";
}

/**
 * Die Auswahllisten, die anwendungsweit gepflegt werden statt je Vorlage:
 * die Statistik soll über alle Protokolle vergleichbar bleiben.
 */
export type SharedChoiceList =
  | "statistik-einsatzart"
  | "statistik-einsatzkriterien";

export interface CatalogField {
  key: string;
  type: FieldType;
  /** Beschriftung, solange die Vorlage keine eigene setzt. */
  label: string;
  /** Gruppe in der Auswahl im Admin. */
  group: string;
  /** Mitgelieferte Auswahlwerte; die Vorlage kann weitere ergänzen. */
  choices?: readonly string[];
  /** Feste Werteliste ohne Ergänzung, z. B. der NACA-Score. */
  fixedChoices?: boolean;
  /** Werte kommen aus einer anwendungsweit gepflegten Liste. */
  sharedChoices?: SharedChoiceList;
  /** Neben der Auswahl ist Freitext möglich. */
  freeText?: boolean;
  /** Ein Feld mit Namen oder Anschrift: unter „Erhöhte Vertraulichkeit“ verborgen. */
  confidential?: boolean;
  /** Ein Hinweis für den Admin, z. B. wie das Feld vorbelegt wird. */
  hint?: string;
}

const field = (
  group: string,
  key: string,
  type: FieldType,
  label: string,
  more: Partial<CatalogField> = {},
): CatalogField => ({ key, type, label, group, ...more });

const P = "Personalien";
const E = "Einsatzinformationen";
const Z = "Zeiten";
const B = "Befund";
const U = "Übergabe und Entlassung";
const V = "Verzicht";
const S = "Unterschriften des Personals";
const W = "Weitere";

export const CATALOG_FIELDS: readonly CatalogField[] = [
  field(P, "personalien.geschlecht", "choice", "Geschlecht", {
    choices: ["weiblich", "männlich", "non-binär", "unbekannt"],
  }),
  field(P, "personalien.vorname", "text", "Vorname", { confidential: true }),
  field(P, "personalien.nachname", "text", "Nachname", { confidential: true }),
  field(P, "personalien.strasse", "text", "Straße & Nummer", {
    confidential: true,
  }),
  field(P, "personalien.plz-ort", "text", "PLZ & Ort", { confidential: true }),
  field(P, "personalien.land", "choice", "Land", {
    choices: ["Deutschland", "Österreich", "Schweiz", "Frankreich"],
    freeText: true,
  }),
  field(P, "personalien.geburtsdatum", "date", "Geburtsdatum"),
  field(P, "personalien.telefon", "text", "Telefon", { confidential: true }),
  field(
    P,
    "personalien.angehoerige",
    "text",
    "Kontaktangaben von Angehörigen",
    {
      confidential: true,
    },
  ),
  field(P, "personalien.personalnummer", "text", "Personalnummer"),
  field(P, "personalien.pls-nummer", "text", "PLS-Nummer", {
    hint: "Nummer im Patientenleitsystem",
  }),
  field(P, "personalien.krankenversicherung", "text", "Krankenversicherung"),
  field(
    P,
    "personalien.versichertennummer",
    "text",
    "Krankenversicherungsnummer",
  ),
  field(P, "personalien.vertraulich", "bool", "Erhöhte Vertraulichkeit", {
    hint: "Name und Anschrift sehen nur die versorgende Stelle und die Führung (Entscheidung 25).",
  }),

  field(E, "einsatz.organisation", "text", "Organisation", {
    hint: "Vorbelegt mit dem Organisationsnamen aus den Einstellungen.",
  }),
  field(E, "einsatz.einsatz", "text", "Einsatz", {
    hint: "Aus dem verknüpften Einsatz übernommen, wo vorhanden (Entscheidung 28).",
  }),
  field(E, "einsatz.externe-nummer", "text", "Externe Einsatznummer"),
  field(E, "einsatz.behandelnde-person", "person", "Behandelnde Person"),
  field(E, "einsatz.team", "person", "Team"),
  field(E, "einsatz.stichwort", "text", "Einsatzstichwort"),
  field(E, "einsatz.meldung", "memo", "Einsatzmeldung"),
  field(E, "einsatz.meldende-person", "text", "Meldende Person"),
  field(E, "einsatz.ereignis-ort", "place", "Ereignis-Ort"),
  field(E, "einsatz.adresse", "text", "Einsatzadresse"),
  field(E, "einsatz.koordinaten", "place", "Koordinaten", {
    hint: "Breite und Länge vom Gerätestandort.",
  }),
  field(E, "einsatz.behandlungs-ort", "place", "Behandlungs-Ort"),
  field(E, "einsatz.fahrzeug", "text", "Fahrzeug", {
    hint: "Auswahl aus den eingesetzten Fahrzeugen folgt mit der Erfassung.",
  }),

  field(Z, "zeiten.alarmierung", "datetime", "Ereignis / Alarmierung"),
  field(Z, "zeiten.benachrichtigung", "datetime", "Benachrichtigung SanDienst"),
  field(Z, "zeiten.ausruecken-trupp", "datetime", "Ausrücken Trupp"),
  field(Z, "zeiten.erstkontakt", "datetime", "Erstkontakt mit Patient"),
  field(
    Z,
    "zeiten.alarmierung-extern",
    "datetime",
    "Alarmierung ext. Einsatzkräfte",
  ),
  field(
    Z,
    "zeiten.alarmierte-kraefte",
    "multi",
    "Alarmierte ext. Einsatzkräfte",
    {
      choices: [
        "Rettungswagen",
        "Krankentransportwagen",
        "Notarzt",
        "Polizei",
        "Luftrettung",
        "Feuerwehr",
      ],
      freeText: true,
    },
  ),
  field(Z, "zeiten.eintreffen-kraefte", "datetime", "Eintreffen Einsatzkräfte"),
  field(Z, "zeiten.uebergabe", "datetime", "Übergabe / Entlassung"),
  field(Z, "zeiten.abruecken-kraefte", "datetime", "Abrücken Einsatzkräfte"),
  field(Z, "zeiten.abruecken-trupp", "datetime", "Abrücken Trupp"),
  field(
    Z,
    "zeiten.eintreffen-stuetzpunkt",
    "datetime",
    "Eintreffen Stützpunkt",
  ),
  field(Z, "zeiten.einsatzende", "datetime", "Einsatzende"),

  field(B, "befund.notfallsituation", "memo", "Notfallsituation"),
  field(B, "befund.verdachtsdiagnose", "memo", "Befunde / Verdachtsdiagnose"),
  field(B, "befund.art-verletzung", "memo", "Art der Verletzung"),
  field(B, "befund.art-hilfeleistung", "memo", "Art der Hilfeleistung"),
  field(B, "befund.naca", "choice", "NACA-Score", {
    choices: [
      "0 – unverletzt",
      "1 – geringfügig, ohne Therapie",
      "2 – abklärungs- und behandlungsbedürftig, in der Regel ambulant",
      "3 – stationäre Behandlung, keine akute Lebensgefahr",
      "4 – ohne akute Lebensgefahr, kurzfristig sich entwickelnde Lebensgefahr nicht auszuschließen",
      "5 – akute Lebensgefahr, ohne Therapie wahrscheinlich tödlich",
      "6 – erfolgreiche Reanimation",
      "7 – erfolglose Reanimation, Tod",
    ],
    fixedChoices: true,
  }),

  field(U, "uebergabe.zustand", "choice", "Zustand bei Entlassung", {
    choices: ["verbessert", "unverändert", "verschlechtert"],
  }),
  field(U, "uebergabe.entlassung", "choice", "Entlassung", {
    choices: [
      "eigenständig",
      "nach Hause",
      "ÖPNV",
      "Taxi / PKW",
      "Angehörige",
      "zurück zur Veranstaltung",
    ],
    freeText: true,
  }),
  field(U, "uebergabe.uebergeben-an", "multi", "Patient übergeben an", {
    choices: [
      "Rettungswagen",
      "Krankentransportwagen",
      "Polizei",
      "Luftrettung",
    ],
  }),
  field(U, "uebergabe.funkrufname", "text", "Funkrufname", {
    hint: "Kennung des übernehmenden Fahrzeugs, z. B. RTW 1/83-1.",
  }),
  field(U, "uebergabe.transportziel", "choice", "Transportziel", {
    choices: [],
    freeText: true,
    hint: "Häufige Ziele (Krankenhäuser) als Auswahlwerte ergänzen.",
  }),
  field(U, "uebergabe.bemerkungen", "memo", "Bemerkungen"),
  field(
    U,
    "uebergabe.unterschrift-transport",
    "signature",
    "Unterschrift Transport",
  ),
  field(
    U,
    "uebergabe.unterschrift-personal",
    "signature",
    "Unterschrift Personal",
  ),

  field(V, "verzicht.zeitpunkt", "datetime", "Zeitpunkt"),
  field(V, "verzicht.verweigert", "multi", "Verweigerte Maßnahmen", {
    choices: ["Medizinische Behandlung", "Transport"],
    freeText: true,
  }),
  field(V, "verzicht.bemerkungen", "memo", "Bemerkungen"),

  field(S, "personal.personal-1", "person", "Personal 1"),
  field(S, "personal.unterschrift-1", "signature", "Unterschrift Personal 1"),
  field(S, "personal.personal-2", "person", "Personal 2"),
  field(S, "personal.unterschrift-2", "signature", "Unterschrift Personal 2"),

  field(W, "weitere.wertsachen", "memo", "Wertsachen"),
  field(W, "weitere.material", "memo", "Verwendetes Material", {
    hint: "Vorerst Freitext (Entscheidung 26).",
  }),
  field(W, "statistik.einsatzart", "choice", "Einsatzart", {
    sharedChoices: "statistik-einsatzart",
  }),
  field(W, "statistik.einsatzkriterien", "multi", "Einsatzkriterien", {
    sharedChoices: "statistik-einsatzkriterien",
  }),
];

const fieldsByKey = new Map(CATALOG_FIELDS.map((f) => [f.key, f]));

export function catalogField(key: string): CatalogField | undefined {
  return fieldsByKey.get(key);
}

/** Die Erklärungstexte, die der Admin pflegt (mit Fassung). */
export const DECLARATION_TEXTS = [
  "verweigerung",
  "einwilligung",
  "aufklaerung",
] as const;

export type DeclarationText = (typeof DECLARATION_TEXTS)[number];

export const DECLARATION_TEXT_LABELS: Record<DeclarationText, string> = {
  verweigerung: "Verweigerungserklärung",
  einwilligung: "Einwilligung zur Weitergabe",
  aufklaerung: "Patientenaufklärung",
};

export function isDeclarationText(value: unknown): value is DeclarationText {
  return (DECLARATION_TEXTS as readonly unknown[]).includes(value);
}

/**
 * Ein fest eingebauter Fachbaustein. Er wird als Ganzes eingefügt, nicht
 * zusammengeklickt; nur seine Überschrift ist änderbar.
 */
export interface CatalogBlock {
  key: string;
  label: string;
  description: string;
  /** Der Erklärungstext, den der Baustein zeigt und unterschreiben lässt. */
  text?: DeclarationText;
}

export const CATALOG_BLOCKS: readonly CatalogBlock[] = [
  {
    key: "koerperskizze",
    label: "Patient-Skizze",
    description: "Körperskizze vorn und hinten mit Markierungen.",
  },
  {
    key: "xabcde",
    label: "xABCDE",
    description:
      "Beurteilung nach xABCDE mit Messwerten und Maßnahmen je Buchstabe, mehrfach mit Zeitpunkt; GCS mit Summe, AVPU, WASB, FAST.",
  },
  {
    key: "sampler",
    label: "SAMPLER",
    description:
      "Anamnese nach SAMPLER mit OPQRST, Auswahlknöpfe und Freitext je Buchstabe.",
  },
  {
    key: "messwerte",
    label: "Messwerte / Überwachung",
    description:
      "Messwerttabelle über die Zeit: AF, SpO₂, O₂-Zufuhr, HF, RR, BZ, Temperatur und frei ergänzbare Zeilen.",
  },
  {
    key: "massnahmen",
    label: "Maßnahmen",
    description: "Maßnahmenliste mit Zeit, beliebig viele.",
  },
  {
    key: "verweigerung",
    label: "Unterschrift Patient (Verweigerung)",
    description:
      "Verweigerungserklärung aus den Einstellungen mit Unterschrift des Patienten.",
    text: "verweigerung",
  },
  {
    key: "einwilligung",
    label: "Datenschutz-Erklärung",
    description:
      "Einwilligung zur Weitergabe aus den Einstellungen, Ja/Nein, „nicht in der Lage zuzustimmen“ und Unterschrift des Patienten.",
    text: "einwilligung",
  },
  {
    key: "aufklaerung",
    label: "Patientenaufklärung",
    description:
      "Aufklärungstext aus den Einstellungen, „Hinweise verstanden“ und Unterschrift des Patienten.",
    text: "aufklaerung",
  },
];

const blocksByKey = new Map(CATALOG_BLOCKS.map((b) => [b.key, b]));

export function catalogBlock(key: string): CatalogBlock | undefined {
  return blocksByKey.get(key);
}
