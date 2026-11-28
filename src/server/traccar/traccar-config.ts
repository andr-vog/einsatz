export type TraccarCredentials =
  | { token: string }
  | { user: string; password: string };

export interface TraccarConfig {
  /** Basis-URL des Traccar-Servers, ohne abschließenden Schrägstrich. */
  url: string;
  credentials: TraccarCredentials;
}

/**
 * Liest die Traccar-Anbindung aus der Umgebung. Ohne `TRACCAR_URL` und ohne
 * Zugangsdaten ist sie aus (`null`); eine halbe Konfiguration ist ein Fehler,
 * damit sie nicht unbemerkt nichts tut.
 */
export function traccarConfig(): TraccarConfig | null {
  const url = process.env.TRACCAR_URL || "";
  const token = process.env.TRACCAR_TOKEN || "";
  const user = process.env.TRACCAR_USER || "";
  const password = process.env.TRACCAR_PASSWORD || "";
  if (!url && !token && !user && !password) return null;
  if (!url) {
    throw new Error(
      "TRACCAR_URL ist nicht gesetzt, aber Traccar-Zugangsdaten sind es.",
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`TRACCAR_URL ist keine gültige URL: ${url}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("TRACCAR_URL muss mit http:// oder https:// beginnen.");
  }
  const base = url.replace(/\/+$/, "");
  if (token) return { url: base, credentials: { token } };
  if (user && password) return { url: base, credentials: { user, password } };
  throw new Error(
    user
      ? "TRACCAR_USER ist gesetzt, TRACCAR_PASSWORD fehlt."
      : "Für Traccar fehlt TRACCAR_TOKEN oder TRACCAR_USER mit TRACCAR_PASSWORD.",
  );
}
