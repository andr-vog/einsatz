import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { SymbolIncident } from "@/incidents/incident";
import {
  SITE_PIN_COLOR,
  SITE_PIN_SIZE,
  SITE_PIN_STATES,
  sitePinDataUrl,
  sitePinState,
} from "./site-pin";

const incident = (over: Partial<SymbolIncident> = {}): SymbolIncident => ({
  number: 3,
  title: "Verletzter Läufer",
  callSigns: [],
  assigned: false,
  closed: false,
  ownsSite: true,
  ...over,
});

describe("sitePinState", () => {
  it("is unerledigt while no vehicle is assigned", () => {
    expect(sitePinState(incident())).toBe("unerledigt");
  });

  it("is laufend once a vehicle is assigned", () => {
    expect(sitePinState(incident({ assigned: true }))).toBe("laufend");
  });

  it("is abgeschlossen when the Einsatz is closed", () => {
    expect(sitePinState(incident({ closed: true, assigned: true }))).toBe(
      "abgeschlossen",
    );
  });
});

describe("sitePinDataUrl", () => {
  it("draws a pin of fixed size in the colour of its state", () => {
    for (const state of SITE_PIN_STATES) {
      const svg = decodeURIComponent(sitePinDataUrl(state).split(",")[1]);
      expect(svg).toContain(`width="${SITE_PIN_SIZE.width}"`);
      expect(svg).toContain(`height="${SITE_PIN_SIZE.height}"`);
      expect(svg).toContain(`fill="${SITE_PIN_COLOR[state]}"`);
    }
  });

  it("gives every state a clearly different colour", () => {
    const [unerledigt, laufend, abgeschlossen] = SITE_PIN_STATES.map(
      (s) => SITE_PIN_COLOR[s],
    );
    expect(deltaE(unerledigt, laufend)).toBeGreaterThan(15);
    expect(deltaE(unerledigt, abgeschlossen)).toBeGreaterThan(15);
    expect(deltaE(laufend, abgeschlossen)).toBeGreaterThan(15);
  });
});

/** Farbabstand ΔE (CIE76) zweier Hex-Farben im Lab-Raum. */
function deltaE(a: string, b: string): number {
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

function lab(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

describe("SITE_PIN_COLOR", () => {
  // Die Farben von FMS-Status, Sprechwunsch und Live-Punkt, wie sie die
  // Karte zeigt (Fallbacks in live-dot.css).
  const statusColors = [
    ...readFileSync(join(__dirname, "live-dot.css"), "utf8").matchAll(
      /#[0-9a-f]{6}\b/gi,
    ),
  ].map((m) => m[0]);

  it("reads the status colours", () => {
    expect(statusColors).toContain("#fa5252");
    expect(statusColors).toContain("#228be6");
  });

  it("stands clearly apart from every status colour, the red above all from Status 4 and the Sprechwunsch red", () => {
    for (const pin of Object.values(SITE_PIN_COLOR)) {
      for (const status of statusColors) {
        expect(deltaE(pin, status), `${pin} vs ${status}`).toBeGreaterThan(15);
      }
    }
  });
});
