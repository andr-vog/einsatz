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
  // Die Meldungen wiederholen die URL nicht: Sie könnte ein Geheimnis tragen.
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("TRACCAR_URL ist keine gültige URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("TRACCAR_URL muss mit http:// oder https:// beginnen.");
  }
  if (
    parsed.protocol === "http:" &&
    process.env.NODE_ENV === "production" &&
    process.env.TRACCAR_ALLOW_HTTP !== "true"
  ) {
    throw new Error(
      "TRACCAR_URL nutzt http://: Zugangsdaten und Positionen gingen unverschlüsselt über das Netz. Bitte https:// verwenden oder, nur in einem abgeschotteten internen Netz, TRACCAR_ALLOW_HTTP=true setzen.",
    );
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(
      "TRACCAR_URL ist nur die Basis-URL; Zugangsdaten gehören in TRACCAR_TOKEN bzw. TRACCAR_USER und TRACCAR_PASSWORD.",
    );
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

/**
 * Warnung für eine Traccar-Anbindung über `http://`: Token bzw. Passwort,
 * Sitzungs-Cookie und alle Positionen gehen dann unverschlüsselt über das
 * Netz. Vertretbar nur in einem abgeschotteten internen Netz; sonst `null`.
 */
export function plainTraccarWarning(config: TraccarConfig): string | null {
  if (!config.url.startsWith("http:")) return null;
  return "TRACCAR_URL nutzt http://: Zugangsdaten und Positionen gehen unverschlüsselt über das Netz. Das ist nur in einem abgeschotteten internen Netz vertretbar (etwa im selben Docker-Netz); sonst https:// verwenden.";
}
