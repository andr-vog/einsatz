import { LoginRateLimiter } from "./rate-limit";

// Prozessweite Zähler (eine Container-Instanz), stabil über HMR hinweg.
const globalForLimiter = globalThis as unknown as {
  einsatzLoginLimiter?: LoginRateLimiter;
  einsatzPasskeyOptionsLimiter?: LoginRateLimiter;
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
