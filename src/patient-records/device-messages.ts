/** Meldungen an UHS- und Helfergeräte, client-sicher. */

export const PATIENT_DEVICE_SIGNED_OUT =
  "Dieses Gerät ist nicht für das Patientenprotokoll angemeldet. Bitte einen neuen QR-Code holen.";

export const INVALID_PATIENT_CODE =
  "Dieser QR-Code ist nicht mehr gültig. Bitte einen neuen holen.";

export const UHS_DEVICE_LOCKED =
  "Das Gerät ist gesperrt. Bitte mit PIN und Namen entsperren.";

/** Nach so langer Zeit ohne Bedienung sperrt sich ein UHS-Gerät. */
export const UHS_LOCK_AFTER_MS = 5 * 60_000;
