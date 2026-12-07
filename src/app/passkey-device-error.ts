/**
 * Was der Nutzer liest, wenn das Gerät eine Passkey-Abfrage nicht beantwortet.
 * `@simplewebauthn/browser` wirft dabei Fehler mit dem Namen des
 * DOMException aus dem Browser; nur der Name ist verlässlich, die Texte
 * unterscheiden sich je Browser und Passwortmanager.
 *
 * Passwortmanager wie Proton Pass oder Bitwarden geben die Abfrage an den
 * Browser zurück, wenn sie gesperrt oder nicht als Anbieter eingeschaltet
 * sind. Dann öffnet sich gleich danach der Passkey-Dialog des Browsers, der
 * ihren Passkey nicht kennt, und es wirkt wie eine Schleife. Darauf weist
 * die Meldung hin.
 */

export const PASSWORD_MANAGER_HINT =
  "Liegt der Passkey in einem Passwortmanager wie Proton Pass oder Bitwarden, diesen vorher entsperren und auf dem Handy als Anbieter für Passkeys einschalten (Android: Einstellungen › Passwörter und Konten).";

export const NO_PASSKEY_CHOSEN = `Kein Passkey gewählt. ${PASSWORD_MANAGER_HINT} Sonst mit Nutzername und Passwort anmelden.`;

export const PASSKEY_QUERY_FAILED =
  "Das Gerät konnte keinen Passkey abfragen. Bitte erneut versuchen oder mit Nutzername und Passwort anmelden.";

export const WRONG_ADDRESS =
  "Passkeys gelten nur unter der eingerichteten Adresse der App. Bitte die App über diese Adresse aufrufen, nicht über eine IP-Adresse oder einen anderen Namen.";

export const ALREADY_ON_DEVICE =
  "Auf diesem Gerät oder in diesem Passwortmanager liegt schon ein Passkey für dieses Konto; ein zweiter ist hier nicht nötig.";

export const DEVICE_CANNOT_CREATE =
  "Dieses Gerät kann keinen passenden Passkey anlegen (er braucht eine Displaysperre, PIN oder einen Fingerabdruck). Bitte einen Passwortmanager oder ein anderes Gerät nutzen.";

const errorName = (error: unknown): string | null =>
  error instanceof Error ? error.name : null;

/**
 * Die Meldung zu einer gescheiterten Anmelde-Abfrage, oder null, wenn eine
 * neuere Abfrage sie abgelöst hat und es nichts zu sagen gibt.
 */
export function passkeyLoginError(error: unknown): string | null {
  switch (errorName(error)) {
    case "AbortError":
      return null;
    case "NotAllowedError":
      return NO_PASSKEY_CHOSEN;
    case "SecurityError":
      return WRONG_ADDRESS;
    default:
      return PASSKEY_QUERY_FAILED;
  }
}

/**
 * Die Meldung zu einer gescheiterten Registrierung, oder null wie bei
 * {@link passkeyLoginError}. `refused` ist der Text der jeweiligen Seite für
 * „kein Passkey angelegt“.
 */
export function passkeyRegistrationError(
  error: unknown,
  refused: string,
): string | null {
  switch (errorName(error)) {
    case "AbortError":
      return null;
    case "NotAllowedError":
      return `${refused} ${PASSWORD_MANAGER_HINT}`;
    case "InvalidStateError":
      return ALREADY_ON_DEVICE;
    case "NotSupportedError":
    case "ConstraintError":
      return DEVICE_CANNOT_CREATE;
    case "SecurityError":
      return WRONG_ADDRESS;
    default:
      return refused;
  }
}
