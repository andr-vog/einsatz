import { databaseTlsFindings } from "./database-tls";
import { maintenanceDatabase } from "./database-urls";
import { grantPatientAccess, grantRuntimeAccess, migrate } from "./migrations";
import { openDb } from "./pg";

async function main() {
  const { url, runtimeRole, patientRole } = maintenanceDatabase(process.env);
  // Läuft die Migration als eigener Dienst, kennt nur sie die URL des
  // Eigentümers: Was der Start der App zu ihren URLs sagt, sagt sie zu allen.
  const { refusal, warnings } = databaseTlsFindings(process.env);
  for (const warning of warnings) console.warn(warning);
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }
  const db = openDb(url);
  try {
    await migrate(db);
    if (runtimeRole) await grantRuntimeAccess(db, runtimeRole);
    if (patientRole) await grantPatientAccess(db, patientRole);
  } finally {
    await db.close();
  }
  console.log(
    runtimeRole
      ? `Migrationen angewandt; Laufzeit-Rolle „${runtimeRole}“ darf Daten lesen und schreiben.`
      : "Migrationen angewandt.",
  );
  if (patientRole) {
    console.log(
      `Rolle „${patientRole}“ darf Patientenprotokolle lesen und schreiben.`,
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
