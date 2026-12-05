import {
  berlinInstant,
  berlinParts,
  formatBerlinShort,
} from "@/time/berlin-clock";
import type { FieldType } from "./field-catalog";
import { isSignature } from "./record-values";

/**
 * Anzeige von Werten eines Patientenprotokolls: Zeiten auf der Berliner Uhr,
 * wie im ETB, gleich welche Zeitzone das Gerät hat.
 */

/** „05.12.26, 10:32“ */
export const formatDateTime = (iso: string | Date): string =>
  formatBerlinShort(iso);

const pad = (n: number) => String(n).padStart(2, "0");

/** Ein Zeitpunkt als Wert eines `datetime-local`-Felds, auf der Berliner Uhr. */
export function toLocalInput(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const p = berlinParts(date);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Der Wert eines `datetime-local`-Felds (Berliner Uhr) als ISO-Zeitpunkt. */
export function fromLocalInput(local: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!match) return "";
  const [, y, mo, d, h, mi] = match.map(Number);
  return new Date(berlinInstant(y, mo, d, h, mi)).toISOString();
}

/** „13:05“ */
export function timeOfDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const p = berlinParts(date);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** Ein Datum `YYYY-MM-DD` als „05.12.1980“. */
export function formatDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : value;
}

/** Das Alter in Jahren zu einem Geburtsdatum `YYYY-MM-DD`, sonst null. */
export function ageOn(birthDate: string, today: Date): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const now = berlinParts(today);
  let age = now.year - y;
  if (now.month < m || (now.month === m && now.day < d)) age -= 1;
  return age >= 0 && age < 150 ? age : null;
}

/** Ein einfacher Wert als Text; Unterschriften und Bausteine zeigt die Ansicht selbst. */
export function formatValue(type: FieldType | null, value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "ja" : "nein";
  if (Array.isArray(value)) return value.join(", ");
  if (isSignature(value)) return "unterschrieben";
  if (typeof value !== "string") return "";
  if (type === "datetime") return value ? formatDateTime(value) : "";
  if (type === "date") return formatDate(value);
  return value;
}
