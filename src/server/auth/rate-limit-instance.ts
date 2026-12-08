import { LoginRateLimiter } from "./rate-limit";

// Prozessweite Zähler (eine Container-Instanz), stabil über HMR hinweg.
const globalForLimiter = globalThis as unknown as {
  einsatzLoginLimiter?: LoginRateLimiter;
  einsatzPasskeyOptionsLimiter?: LoginRateLimiter;
  einsatzRegistrationLimiter?: LoginRateLimiter;
  einsatzPasswordResetLimiter?: LoginRateLimiter;
};

globalForLimiter.einsatzLoginLimiter ??= new LoginRateLimiter();
export const loginRateLimiter = globalForLimiter.einsatzLoginLimiter;

/**
 * Anmelde-Abfragen für Passkeys entstehen ohne Anmeldung und landen in der
 * Datenbank: höchstens 30 je Adresse in fünf Minuten, IPv6 je /48, damit ein
 * einzelner Anschluss nicht viele Adressen zugleich nutzt.
 */
globalForLimiter.einsatzPasskeyOptionsLimiter ??= new LoginRateLimiter(
  30,
  30,
  5 * 60_000,
  48,
);
export const passkeyOptionsLimiter =
  globalForLimiter.einsatzPasskeyOptionsLimiter;

/**
 * Registrieren und Einladungen einlösen geht ohne Anmeldung und prüft ein
 * Passwort: höchstens 30 je Adresse in fünf Minuten, IPv6 je /48. Genug für
 * eine Bereitschaft hinter einem gemeinsamen WLAN.
 */
globalForLimiter.einsatzRegistrationLimiter ??= new LoginRateLimiter(
  30,
  30,
  5 * 60_000,
  48,
);
export const registrationLimiter = globalForLimiter.einsatzRegistrationLimiter;

/**
 * „Passwort vergessen“ geht ohne Anmeldung und verschickt Mails: höchstens 5
 * Anfragen je Adresse in 15 Minuten, IPv6 je /64 (Spezifikation 26).
 */
globalForLimiter.einsatzPasswordResetLimiter ??= new LoginRateLimiter(
  5,
  5,
  15 * 60_000,
  64,
);
export const passwordResetLimiter =
  globalForLimiter.einsatzPasswordResetLimiter;
