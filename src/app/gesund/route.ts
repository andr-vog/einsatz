import { getDb } from "@/server/db/pg";

/** So lange darf die Datenbank für die Antwort brauchen. */
const DATABASE_TIMEOUT_MS = 3_000;

/**
 * Ob die App läuft und ihre Datenbank erreicht: „ok“ oder 503. Ohne
 * Anmeldung, denn danach fragen der Healthcheck des Containers und die
 * Überwachung von außen (README, „Erreichbarkeit überwachen“). Verrät
 * deshalb nichts weiter, weder Version noch Fehler.
 */
export async function GET() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      getDb().query("SELECT 1"),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Zeitüberschreitung")),
          DATABASE_TIMEOUT_MS,
        );
      }),
    ]);
  } catch (err) {
    console.error("Gesundheitsprüfung: Datenbank antwortet nicht", err);
    return answer(503, "nicht bereit");
  } finally {
    clearTimeout(timer);
  }
  return answer(200, "ok");
}

const answer = (status: number, text: string) =>
  new Response(text, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
