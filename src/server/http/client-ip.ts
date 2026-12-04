import { createHash, timingSafeEqual } from "node:crypto";

/** Höchstens so viele Proxys dürfen vor der App stehen. */
const MAX_PROXY_HOPS = 10;

/**
 * Wie viele vertrauenswürdige Reverse-Proxys vor der App stehen
 * (`TRUSTED_PROXY_HOPS`, Standard 1: nur Caddy). Mit einem Gateway oder
 * Tunnel davor sind es 2.
 */
export function trustedProxyHops(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = env.TRUSTED_PROXY_HOPS?.trim();
  if (!raw) return 1;
  const hops = Number(raw);
  if (!Number.isInteger(hops) || hops < 1 || hops > MAX_PROXY_HOPS) {
    throw new Error(
      `TRUSTED_PROXY_HOPS muss eine ganze Zahl von 1 bis ${MAX_PROXY_HOPS} sein, nicht „${raw}“.`,
    );
  }
  return hops;
}

/**
 * Ermittelt die Client-IP aus dem X-Forwarded-For-Header. Jeder Proxy hängt
 * die Adresse, von der er die Anfrage bekam, rechts an einen vom Client evtl.
 * gefälschten Header an. Bei `hops` vertrauenswürdigen Proxys ist daher der
 * `hops`-te Eintrag von rechts die echte Client-IP; alles links davon kann
 * der Client frei wählen.
 *
 * **Deploy-Invariante:** Das stimmt nur, wenn die App ausschließlich über
 * genau diese Proxys erreichbar ist und `TRUSTED_PROXY_HOPS` ihre Zahl nennt.
 * Ist die App direkt erreichbar, wählt der Client den Eintrag selbst und
 * umgeht das Rate-Limit ({@link ../auth/rate-limit}). Fehlt der Header oder
 * ist er kürzer als die Proxykette, teilen sich alle Anfragen den Eimer
 * `"local"`.
 */
export function clientIpFromForwardedFor(
  forwardedFor: string | null,
  hops = 1,
): string {
  const parts = (forwardedFor ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length >= hops ? parts[parts.length - hops] : "local";
}

/** Der Eimer aller Anfragen, die nicht über den Proxy mit `PROXY_SECRET` kamen. */
export const UNPROXIED = "ohne-proxy";

/**
 * Ob die Anfrage über den eigenen Proxy kam: Ist `PROXY_SECRET` gesetzt, setzt
 * der Proxy es im Header `X-Einsatz-Proxy` (und überschreibt, was der Client
 * dort schickt). Ein anderer Container im selben Netz, der die App direkt
 * erreicht, kennt es nicht. Ohne `PROXY_SECRET` gilt jede Anfrage als
 * geproxyt, wie bisher.
 */
function fromProxy(headers: Headers): boolean {
  const secret = process.env.PROXY_SECRET;
  if (!secret) return true;
  const sent = headers.get("x-einsatz-proxy") ?? "";
  const expected = createHash("sha256").update(secret).digest();
  const actual = createHash("sha256").update(sent).digest();
  return timingSafeEqual(expected, actual);
}

/**
 * Die Client-IP einer Anfrage, nach `TRUSTED_PROXY_HOPS`. Kam sie nicht über
 * den Proxy mit `PROXY_SECRET`, teilen sich alle solchen Anfragen einen Eimer:
 * Ein gefälschtes X-Forwarded-For umgeht dann kein Limit je Adresse.
 */
export function clientIp(headers: Headers): string {
  if (!fromProxy(headers)) return UNPROXIED;
  const forwardedFor = headers.get("x-forwarded-for");
  if (!forwardedFor && process.env.NODE_ENV === "production") {
    console.warn(
      "Anfrage ohne X-Forwarded-For: Läuft die App ohne Reverse-Proxy? Das Anmelde-Limit gilt dann für alle gemeinsam.",
    );
  }
  return clientIpFromForwardedFor(forwardedFor, trustedProxyHops());
}
