import { ValidationError } from "@/server/validation";

const SPELLED_OUT: Record<string, string> = {
  ä: "ae",
  ö: "oe",
  ü: "ue",
  Ä: "Ae",
  Ö: "Oe",
  Ü: "Ue",
  ß: "ss",
};

/**
 * Ein Namensteil für den Nutzernamen: Umlaute und ß ausgeschrieben, Akzente
 * weg, jedes Wort (getrennt durch Leerzeichen, Bindestrich, Apostroph) mit
 * großem Anfangsbuchstaben, alles andere entfällt.
 */
function namePart(text: string): string {
  return text
    .replace(/[äöüÄÖÜß]/g, (c) => SPELLED_OUT[c])
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join("");
}

/**
 * Der Nutzername eines Helfers nach festem Schema (Spezifikation 24):
 * Kürzel der Gliederung + Vorname + Nachname, „STMVicoVogelgesang“.
 */
export function helferUsername(
  abbreviation: string,
  firstName: string,
  lastName: string,
): string {
  const first = namePart(firstName);
  const last = namePart(lastName);
  if (!first || !last) {
    throw new ValidationError("Vorname und Nachname brauchen Buchstaben.");
  }
  return `${abbreviation}${first}${last}`;
}

/**
 * Wie eine Person in ETB, Protokollen und Listen heißt: „Stefan Koch (GRO)“,
 * ohne Kürzel nur der Name.
 */
export function helferDisplayName(person: {
  firstName: string;
  lastName: string;
  abbreviation: string | null;
}): string {
  const name = `${person.firstName} ${person.lastName}`;
  return person.abbreviation ? `${name} (${person.abbreviation})` : name;
}
