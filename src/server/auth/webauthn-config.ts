import { totpIssuer } from "./totp";

/** Wofür Passkeys gelten: Relying-Party-ID, ihr Anzeigename und die erlaubten Origins. */
export interface WebAuthnConfig {
  rpId: string;
  rpName: string;
  origins: string[];
}

/** Ohne Angabe in der Entwicklung: der Dev-Server auf Port 3000. */
const DEV_CONFIG = { rpId: "localhost", origins: ["http://localhost:3000"] };

/**
 * Die Passkey-Einstellungen aus der Umgebung: `WEBAUTHN_RP_ID` (die Domain,
 * an die Passkeys gebunden sind) und `WEBAUTHN_ORIGINS` (kommagetrennt, ohne
 * Angabe `https://<RP-ID>`), etwa für Tunnel- und Gateway-Domain. Ohne
 * `WEBAUTHN_RP_ID` sind Passkeys in Produktion aus (null); in der
 * Entwicklung gilt der Dev-Server auf localhost:3000. In Produktion gelten
 * nur `https`-Origins. Wirft bei ungültigen Angaben.
 */
export function webauthnConfig(
  env: Record<string, string | undefined> = process.env,
): WebAuthnConfig | null {
  const rpId = env.WEBAUTHN_RP_ID?.trim() ?? "";
  if (!rpId) {
    if (env.NODE_ENV === "production") return null;
    return { ...DEV_CONFIG, rpName: totpIssuer() };
  }
  if (!/^[a-z0-9.-]+$/i.test(rpId) || rpId.startsWith(".")) {
    throw new Error(
      `WEBAUTHN_RP_ID muss eine Domain ohne Schema und Port sein, etwa einsatz.example.org (ist: ${rpId}).`,
    );
  }
  const listed = (env.WEBAUTHN_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const origins = listed.length > 0 ? listed : [`https://${rpId}`];
  for (const origin of origins) {
    assertOrigin(origin, rpId);
    if (env.NODE_ENV === "production" && !origin.startsWith("https://")) {
      throw new Error(
        `WEBAUTHN_ORIGINS: „${origin}“ ist in Produktion nicht erlaubt; Passkeys gelten nur über https.`,
      );
    }
  }
  return { rpId: rpId.toLowerCase(), rpName: totpIssuer(), origins };
}

function assertOrigin(origin: string, rpId: string): void {
  let url: URL | null = null;
  try {
    url = new URL(origin);
  } catch {}
  const host = url?.hostname.toLowerCase() ?? "";
  const id = rpId.toLowerCase();
  if (
    !url ||
    url.origin !== origin ||
    (host !== id && !host.endsWith(`.${id}`))
  ) {
    throw new Error(
      `WEBAUTHN_ORIGINS: „${origin}“ ist kein Origin (Schema, Host, ggf. Port) unter ${rpId}.`,
    );
  }
}
