import { pruneExpiredFailures } from "@/server/auth/account-lock";
import { pruneKnownDevices } from "@/server/auth/known-devices";
import { pruneResetLinks } from "@/server/auth/password-reset";
import { getDb } from "@/server/db/pg";
import { pruneLoginEntries } from "./system-log";

/** Einmal am Tag; die Frist selbst steht in der Datenbank. */
export const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** An globalThis gepinnt wie Traccar: Im Dev-Modus soll nur ein Lauf ticken. */
const globalForPruning = globalThis as unknown as {
  __einsatzLoginLogPruning?: ReturnType<typeof setInterval>;
};

/**
 * Löscht beim Start und danach täglich die abgelaufenen Anmeldeeinträge im
 * Systemprotokoll, dazu verfallene Fehlversuche und Sperren der Kontosperre
 * lange nicht genutzte bekannte Geräte und alte Rücksetzlinks. Ein Fehler hält den Server nicht
 * an; der nächste Lauf versucht es erneut.
 */
export function startLoginLogPruning(
  prune: () => Promise<unknown> = async () => {
    const db = getDb();
    await pruneLoginEntries(db);
    await pruneExpiredFailures(db);
    await pruneKnownDevices(db);
    await pruneResetLinks(db);
  },
): void {
  if (globalForPruning.__einsatzLoginLogPruning) return;
  const run = () => {
    prune().catch((error) =>
      console.error("Anmeldeeinträge nicht aufgeräumt:", error),
    );
  };
  run();
  globalForPruning.__einsatzLoginLogPruning = setInterval(
    run,
    PRUNE_INTERVAL_MS,
  );
}

export function stopLoginLogPruning(): void {
  clearInterval(globalForPruning.__einsatzLoginLogPruning);
  globalForPruning.__einsatzLoginLogPruning = undefined;
}
