/** Meldungen an UHS- und Helfergeräte, client-sicher. */

export const PATIENT_DEVICE_SIGNED_OUT =
  "Kein Zugang zum Patientenprotokoll. Wer auf ein Fahrzeug oder in eine UHS eingeteilt ist, meldet sich mit dem eigenen Konto an; ein UHS-Tablet teilt die Führung unter „Einteilung“ einer UHS zu.";

export const UHS_DEVICE_LOCKED =
  "Das Tablet ist gesperrt. Bitte mit Namen und Tablet-PIN entsperren.";

/** Nach so langer Zeit ohne Bedienung sperrt sich das UHS-Tablet. */
export const UHS_LOCK_AFTER_MS = 5 * 60_000;
