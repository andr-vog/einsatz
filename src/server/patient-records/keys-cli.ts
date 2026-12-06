import { checkKeyDir, patientKeyDir } from "./key-store";

/**
 * Schlüssel des Patientenprotokolls prüfen, im Container:
 *
 *   npm run patient:keys -- verify [verzeichnis]
 *
 * Öffnet jeden Schlüssel in `verzeichnis` (ohne: `PATIENT_KEY_DIR`) mit dem
 * aktuellen `AUTH_ENCRYPTION_KEY`. Gedacht für den Rücksicherungstest einer
 * externen Sicherung des Volumes (deploy/extern-sichern.sh pruefen). Gibt
 * nur Zahlen und Dateinamen aus, nie einen Schlüssel.
 */
async function main(): Promise<void> {
  const [command, dir = patientKeyDir()] = process.argv.slice(2);
  if (command !== "verify") {
    console.error("Aufruf: npm run patient:keys -- verify [verzeichnis]");
    process.exit(2);
  }
  const result = await checkKeyDir(dir);
  for (const problem of result.problems) console.error(problem);
  const summary = `${result.keys} Schlüssel von ${result.frameOperations} Rahmeneinsätzen in ${dir} lassen sich öffnen`;
  if (result.problems.length > 0) {
    console.error(`${summary}; ${result.problems.length} Problem(e).`);
    process.exit(1);
  }
  console.log(`In Ordnung: ${summary}.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
