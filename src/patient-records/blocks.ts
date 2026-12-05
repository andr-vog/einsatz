/**
 * Die fest eingebauten Fachbausteine des Patientenprotokolls (Spezifikation
 * 20, Anhang Quelle C): ihre Auswahlwerte und die Form ihrer Werte. Die
 * Erfassung zeigt sie als große Auswahlknöpfe; gespeichert wird je Baustein
 * ein Objekt unter dem Schlüssel des Bausteins.
 */

/** Eine Gruppe von Auswahlknöpfen; `single` erlaubt nur einen Wert. */
export interface ChoiceGroup {
  id: string;
  label: string;
  choices: readonly string[];
  single?: boolean;
}

/** Ein Messwert, als Zeile der Messwerttabelle. */
export interface VitalSign {
  id: string;
  label: string;
  unit: string;
}

/** Die üblichen Messwerte (Zeilen der Messwerttabelle). */
export const VITAL_SIGNS: readonly VitalSign[] = [
  { id: "af", label: "AF", unit: "/min" },
  { id: "spo2", label: "SpO₂", unit: "%" },
  { id: "o2", label: "O₂-Zufuhr", unit: "l/min" },
  { id: "hf", label: "HF", unit: "/min" },
  { id: "rr", label: "RR", unit: "mmHg" },
  { id: "bz", label: "BZ", unit: "mg/dl" },
  { id: "temp", label: "Temp.", unit: "°C" },
];

const vital = (id: string) => VITAL_SIGNS.find((v) => v.id === id) as VitalSign;

export type XabcdeLetter = "x" | "a" | "b" | "c" | "d" | "e";

export interface XabcdeArea {
  letter: XabcdeLetter;
  title: string;
  findings: readonly ChoiceGroup[];
  /** Messwerte, die in dieser Beurteilung erfasst und in der Tabelle gezeigt werden. */
  vitals: readonly VitalSign[];
  measures: readonly string[];
}

const LEFT_RIGHT = (id: string, label: string, choices: readonly string[]) => [
  { id: `${id}-re`, label: `${label} rechts`, choices },
  { id: `${id}-li`, label: `${label} links`, choices },
];

const PUPILS = [
  "eng",
  "mittel",
  "weit",
  "entrundet",
  "verlangsamt",
  "auf Licht reagierend",
  "fehlt oder Prothese",
];

const LIMBS = [
  "Arm normal",
  "Arm vermindert",
  "Arm fehlt",
  "Bein normal",
  "Bein vermindert",
  "Bein fehlt",
];

const REGIONS = [
  "Kopf",
  "Nacken",
  "Thorax",
  "Abdomen",
  "Becken",
  "Oberarm",
  "Unterarm",
  "Oberschenkel",
  "Unterschenkel",
];

export const XABCDE: readonly XabcdeArea[] = [
  {
    letter: "x",
    title: "Exsanguination – kritische Blutung",
    findings: [
      {
        id: "x-blutung",
        label: "Äußere Blutung",
        choices: ["keine", "arteriell", "venös"],
      },
      { id: "x-ort", label: "Ort", choices: REGIONS },
    ],
    vitals: [],
    measures: ["Druckverband", "Beckengurt", "Tourniquet"],
  },
  {
    letter: "a",
    title: "Airway – Atemweg",
    findings: [
      {
        id: "a-atemweg",
        label: "Atemweg",
        choices: ["frei", "verlegt"],
        single: true,
      },
    ],
    vitals: [],
    measures: [
      "manuell ausgeräumt",
      "abgesaugt",
      "Bolus entfernt",
      "Stiff-Neck",
      "Guedel-Tubus",
      "Larynxtubus",
      "Wendl-Tubus",
      "Endotrachealtubus",
    ],
  },
  {
    letter: "b",
    title: "Breathing – Atmung",
    findings: [
      {
        id: "b-atmung",
        label: "Atmung",
        choices: [
          "suffizient",
          "Apnoe",
          "Dyspnoe",
          "Tachypnoe / Hyperventilation",
          "Bradypnoe",
          "Schnappatmung",
        ],
      },
      {
        id: "b-geraeusche",
        label: "Atemgeräusche",
        choices: [
          "normal",
          "inspiratorischer Stridor",
          "exspiratorischer Stridor",
        ],
      },
      ...LEFT_RIGHT("b-lunge", "Lunge", [
        "normal",
        "nicht belüftet",
        "obstruktiv",
        "Rasselgeräusch",
      ]),
    ],
    vitals: [vital("af"), vital("spo2")],
    measures: [
      "Sauerstoffgabe",
      "Beatmung",
      "Entlastungspunktion rechts",
      "Entlastungspunktion links",
    ],
  },
  {
    letter: "c",
    title: "Circulation – Kreislauf",
    findings: [
      {
        id: "c-puls",
        label: "Puls",
        choices: [
          "pulslos",
          "rhythmisch",
          "arrhythmisch",
          "schwach",
          "stark",
          "bradykard",
          "tachykard",
        ],
      },
      {
        id: "c-rekap",
        label: "Rekapillarisierungszeit",
        choices: ["unter 2 s", "über 2 s"],
        single: true,
      },
      { id: "c-blutungen", label: "Starke Blutungen", choices: REGIONS },
      {
        id: "c-ekg",
        label: "EKG",
        choices: [
          "Sinusrhythmus",
          "Asystolie",
          "PEA",
          "Bradykardie",
          "Tachykardie",
          "Schrittmacher",
          "Kammerflimmern",
          "Kammertachykardie",
          "Infarkt-EKG",
          "PSVT",
          "AV-Block I",
          "AV-Block II Wenckebach",
          "AV-Block II Mobitz",
          "AV-Block III",
          "Vorhofflimmern",
          "SVES",
          "VES monomorph",
          "VES polymorph",
        ],
      },
    ],
    vitals: [vital("hf"), vital("rr")],
    measures: [
      "Druckverband",
      "Tourniquet",
      "Beckengurt",
      "CPR",
      "Defibrillation",
    ],
  },
  {
    letter: "d",
    title: "Disability – Bewusstsein",
    findings: [
      {
        id: "d-orientierung",
        label: "Orientierung",
        choices: [
          "örtlich orientiert",
          "örtlich desorientiert",
          "zeitlich orientiert",
          "zeitlich desorientiert",
          "zur Person orientiert",
          "zur Person desorientiert",
          "situativ orientiert",
          "situativ desorientiert",
        ],
      },
      {
        id: "d-bewusstsein",
        label: "Bewusstseinslage",
        choices: ["wach", "somnolent", "soporös", "bewusstlos"],
        single: true,
      },
      {
        id: "d-avpu",
        label: "AVPU",
        choices: [
          "A – wach",
          "V – reagiert auf Ansprache",
          "P – reagiert auf Schmerz",
          "U – reagiert nicht",
        ],
        single: true,
      },
      { id: "d-meningismus", label: "Meningismus", choices: ["Meningismus"] },
      ...LEFT_RIGHT("d-pupille", "Pupille", PUPILS),
      ...LEFT_RIGHT("d-extremitaeten", "Extremitätenbewegung", LIMBS),
    ],
    vitals: [vital("bz")],
    measures: [],
  },
  {
    letter: "e",
    title: "Exposure – Entkleiden, Wärmeerhalt",
    findings: [
      {
        id: "e-haut",
        label: "Haut",
        choices: [
          "blass",
          "feucht",
          "rosig",
          "warm",
          "kalt",
          "zittert",
          "trocken",
        ],
      },
    ],
    vitals: [vital("temp")],
    measures: ["Wärmeerhalt"],
  },
];

/** Glasgow Coma Scale: je Bereich die Punkte mit Bedeutung. */
export const GCS = [
  {
    id: "augen",
    label: "GCS Augenöffnung",
    points: [
      [4, "spontan"],
      [3, "auf Aufforderung"],
      [2, "auf Schmerzreiz"],
      [1, "keine Reaktion"],
    ],
  },
  {
    id: "verbal",
    label: "GCS verbale Reaktion",
    points: [
      [5, "orientiert"],
      [4, "desorientiert"],
      [3, "Wortsalat"],
      [2, "unverständliche Laute"],
      [1, "keine Reaktion"],
    ],
  },
  {
    id: "motorik",
    label: "GCS motorische Reaktion",
    points: [
      [6, "auf Aufforderung"],
      [5, "gezielte Abwehr"],
      [4, "ungezielte Abwehr"],
      [3, "Beugesynergismen"],
      [2, "Strecksynergismen"],
      [1, "keine Reaktion"],
    ],
  },
] as const satisfies readonly {
  id: string;
  label: string;
  points: readonly (readonly [number, string])[];
}[];

export type GcsArea = (typeof GCS)[number]["id"];

/** Eine Beurteilung nach xABCDE zu einem Zeitpunkt. */
export interface XabcdeAssessment {
  id: string;
  /** ISO-Zeitpunkt. */
  at: string;
  /** Je Gruppe von Auswahlknöpfen die gewählten Werte. */
  findings: Record<string, string[]>;
  /** Je Buchstabe die gewählten Maßnahmen. */
  measures: Partial<Record<XabcdeLetter, string[]>>;
  /** Je Buchstabe Freitext. */
  notes: Partial<Record<XabcdeLetter, string>>;
  /** Messwerte dieser Beurteilung, je Messwert als Text. */
  vitals: Record<string, string>;
  gcs: Partial<Record<GcsArea, number>>;
}

export interface XabcdeValue {
  assessments: XabcdeAssessment[];
}

/** Die GCS-Summe, wenn alle drei Bereiche bewertet sind. */
export function gcsSum(gcs: Partial<Record<GcsArea, number>>): number | null {
  const { augen, verbal, motorik } = gcs;
  if (augen === undefined || verbal === undefined || motorik === undefined) {
    return null;
  }
  return augen + verbal + motorik;
}

export type SamplerLetter = "s" | "a" | "m" | "p" | "l" | "e" | "r";

export interface SamplerArea {
  letter: SamplerLetter;
  title: string;
  groups: readonly ChoiceGroup[];
}

export const SAMPLER: readonly SamplerArea[] = [
  {
    letter: "s",
    title: "Symptome & Zeichen (OPQRST)",
    groups: [
      {
        id: "s-symptome",
        label: "Symptome",
        choices: [
          "Allgemeines Unwohlsein",
          "Schmerzen",
          "AZ-Reduktion",
          "Schwindel",
          "Übelkeit",
          "Erbrechen",
          "Schwäche",
          "Temperatur",
          "Dyspnoe",
        ],
      },
      {
        id: "s-onset",
        label: "O – Beginn & Auslöser",
        choices: [
          "plötzlich",
          "allmählich",
          "früher schon gleiche Beschwerden",
        ],
      },
      {
        id: "s-palliation",
        label: "P – Linderung & Verstärkung",
        choices: [
          "Ruhigstellung",
          "Extension",
          "Nitro",
          "Sauerstoffgabe",
          "sitzend",
          "liegend",
        ],
      },
      {
        id: "s-quality",
        label: "Q – Qualität & Schmerzart",
        choices: ["stechend", "drückend", "reißend", "pulsierend", "brennend"],
      },
      {
        id: "s-radiation",
        label: "R – Ausstrahlung & Lokalisation",
        choices: [
          "keine",
          "Arm",
          "Nacken",
          "Schulter",
          "Rücken",
          "Abdomen",
          "links",
          "rechts",
        ],
      },
      {
        id: "s-severity",
        label: "S – Intensität (0–10)",
        choices: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
        single: true,
      },
      { id: "s-time", label: "T – Dauer", choices: ["andauernd"] },
    ],
  },
  {
    letter: "a",
    title: "Allergien",
    groups: [
      {
        id: "a-allergien",
        label: "Allergien",
        choices: [
          "keine",
          "ASS",
          "Paracetamol",
          "Antibiotika",
          "Opiate",
          "Jod",
          "Latex",
          "Pollen",
          "Insektengifte",
          "Laktose",
        ],
      },
    ],
  },
  {
    letter: "m",
    title: "Medikamente",
    groups: [{ id: "m-medikamente", label: "Medikamente", choices: ["keine"] }],
  },
  {
    letter: "p",
    title: "Krankheitsgeschichte",
    groups: [
      {
        id: "p-vorerkrankungen",
        label: "Vorerkrankungen",
        choices: [
          "keine",
          "Diabetes",
          "Epilepsie",
          "zerebrales Ereignis",
          "KHK",
          "Hypertonie",
          "Lungenembolie",
          "Asthma",
          "COPD",
          "Tumorleiden",
          "psychische Erkrankung",
          "Hepatitis",
          "HIV",
        ],
      },
    ],
  },
  {
    letter: "l",
    title: "Letzte Mahlzeit",
    groups: [
      {
        id: "l-mahlzeit",
        label: "Letzte Mahlzeit",
        choices: ["keine", "Morgen", "Mittag", "Abend"],
      },
    ],
  },
  { letter: "e", title: "Ereignis davor", groups: [] },
  {
    letter: "r",
    title: "Risikofaktoren",
    groups: [
      {
        id: "r-risiko",
        label: "Risikofaktoren",
        choices: [
          "keine",
          "Nikotin",
          "Alkohol",
          "Übergewicht",
          "Diabetes",
          "Drogen",
          "Schwangerschaft",
        ],
      },
    ],
  },
];

export interface SamplerValue {
  choices: Record<string, string[]>;
  notes: Partial<Record<SamplerLetter, string>>;
}

/** Eine Spalte der Messwerttabelle: ein Zeitpunkt. */
export interface VitalsColumn {
  id: string;
  at: string;
}

/** Eine im Protokoll ergänzte Zeile der Messwerttabelle. */
export interface VitalsRow {
  id: string;
  label: string;
}

export interface VitalsValue {
  columns: VitalsColumn[];
  rows: VitalsRow[];
  /** Je Zeile, je Spalte der Wert als Text („120/80“). */
  cells: Record<string, Record<string, string>>;
}

/** Die häufigsten Maßnahmen als Schnellwahl; alles andere als Freitext. */
export const COMMON_MEASURES: readonly string[] = [
  "Lagerung",
  "Wundversorgung",
  "Kühlung",
  "Wärmeerhalt",
  "Sauerstoffgabe",
  "Betreuung",
  "Getränk",
  "Ruhigstellung",
  "Blutzuckermessung",
  "EKG",
];

export interface MeasureItem {
  id: string;
  at: string;
  text: string;
}

export interface MeasuresValue {
  items: MeasureItem[];
}

/** Eine Markierung auf der Körperskizze, Lage in Anteilen (0–1). */
export interface BodyMark {
  id: string;
  side: "vorn" | "hinten";
  x: number;
  y: number;
  note: string;
}

export interface BodyMapValue {
  marks: BodyMark[];
}

/** Was ein Erklärungsbaustein (Verweigerung, Einwilligung, Aufklärung) festhält. */
export interface DeclarationValue {
  /** Einwilligung: ja oder nein. */
  consent?: "ja" | "nein";
  /** Einwilligung: Patient ist nicht in der Lage zuzustimmen. */
  unable?: boolean;
  /** Aufklärung: Hinweise verstanden. */
  understood?: boolean;
  signature?: { image: string };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Werte eines Bausteins, auch wenn noch nichts oder Unbrauchbares gespeichert ist. */
export function xabcdeOf(value: unknown): XabcdeValue {
  const list =
    isObject(value) && Array.isArray(value.assessments)
      ? value.assessments
      : [];
  return { assessments: list as XabcdeAssessment[] };
}

export function vitalsOf(value: unknown): VitalsValue {
  const v = isObject(value) ? value : {};
  return {
    columns: Array.isArray(v.columns)
      ? (v.columns as VitalsValue["columns"])
      : [],
    rows: Array.isArray(v.rows) ? (v.rows as VitalsValue["rows"]) : [],
    cells: isObject(v.cells) ? (v.cells as VitalsValue["cells"]) : {},
  };
}

export function samplerOf(value: unknown): SamplerValue {
  const v = isObject(value) ? value : {};
  return {
    choices: isObject(v.choices) ? (v.choices as SamplerValue["choices"]) : {},
    notes: isObject(v.notes) ? (v.notes as SamplerValue["notes"]) : {},
  };
}

export function measuresOf(value: unknown): MeasuresValue {
  const v = isObject(value) ? value : {};
  return {
    items: Array.isArray(v.items) ? (v.items as MeasuresValue["items"]) : [],
  };
}

export function bodyMapOf(value: unknown): BodyMapValue {
  const v = isObject(value) ? value : {};
  return { marks: Array.isArray(v.marks) ? (v.marks as BodyMark[]) : [] };
}

export function declarationOf(value: unknown): DeclarationValue {
  return isObject(value) ? (value as DeclarationValue) : {};
}

/** Eine Spalte der Tabelle: eigene Messung oder eine xABCDE-Beurteilung. */
export interface VitalsTableColumn {
  id: string;
  at: string;
  fromAssessment: boolean;
}

/** Die Spalten der Messwerttabelle nach der Zeit, mit denen der Beurteilungen. */
export function vitalsColumns(
  vitals: VitalsValue,
  xabcde: XabcdeValue,
): VitalsTableColumn[] {
  return [
    ...vitals.columns.map((c) => ({ ...c, fromAssessment: false })),
    ...xabcde.assessments.map((a) => ({
      id: a.id,
      at: a.at,
      fromAssessment: true,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));
}
