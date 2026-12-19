/**
 * Wer gerade eine Lageansicht eines Rahmeneinsatzes offen hat, gemessen an
 * ihrer Live-Verbindung, und wer sie in letzter Zeit verloren hat, ohne
 * zurückzukommen. Der Abschluss nennt diese Namen: Dort können offline
 * geschriebene ETB-Einträge warten (Spezifikation 27). Nur ein Hinweis: Wer
 * das Fenster einfach schließt, steht ebenso darin. Wie der Event-Bus an
 * globalThis gepinnt (eine Instanz, alle Routen desselben Prozesses).
 */

/** So lange nennt der Abschluss einen Verbindungsverlust. */
export const LOST_WITHIN_MS = 30 * 60_000;

interface Presence {
  open: number;
  lostAt: number | null;
}

const globalForPresence = globalThis as unknown as {
  __einsatzLageansichtPresence?: Map<string, Map<string, Presence>>;
};
globalForPresence.__einsatzLageansichtPresence ??= new Map();
const byFrameOperation = globalForPresence.__einsatzLageansichtPresence;

/**
 * Meldet eine offene Lageansicht von `name` an; die zurückgegebene Abmeldung
 * (idempotent) merkt sich, wann die letzte davon verloren ging.
 */
export function enterLageansicht(
  frameOperationId: string,
  name: string,
  now = Date.now(),
): (at?: number) => void {
  let people = byFrameOperation.get(frameOperationId);
  if (!people) {
    people = new Map();
    byFrameOperation.set(frameOperationId, people);
  }
  const presence = people.get(name) ?? { open: 0, lostAt: null };
  presence.open += 1;
  presence.lostAt = null;
  people.set(name, presence);
  forgetOld(people, now);
  let left = false;
  return (at = Date.now()) => {
    if (left) return;
    left = true;
    presence.open -= 1;
    if (presence.open === 0) presence.lostAt = at;
  };
}

/** Wer die Live-Verbindung in den letzten {@link LOST_WITHIN_MS} verlor und nicht zurückkam. */
export function recentlyLost(
  frameOperationId: string,
  now = Date.now(),
): { name: string; lostAt: Date }[] {
  const people = byFrameOperation.get(frameOperationId);
  if (!people) return [];
  forgetOld(people, now);
  return [...people.entries()]
    .filter(([, p]) => p.open === 0 && p.lostAt !== null)
    .map(([name, p]) => ({ name, lostAt: new Date(p.lostAt as number) }))
    .sort((a, b) => a.lostAt.getTime() - b.lostAt.getTime());
}

function forgetOld(people: Map<string, Presence>, now: number): void {
  for (const [name, p] of people) {
    if (p.open === 0 && p.lostAt !== null && now - p.lostAt > LOST_WITHIN_MS)
      people.delete(name);
  }
}
