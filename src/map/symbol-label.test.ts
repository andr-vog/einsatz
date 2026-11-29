import { describe, expect, it } from "vitest";
import { symbolLabel } from "./symbol-label";

describe("symbolLabel", () => {
  it("shows the Bezeichnung with its Live-Punkt", () => {
    const el = symbolLabel({ label: "RK 83/1", live: "stale" });
    expect(el.textContent).toBe("RK 83/1");
    const dot = el.querySelector(".live-dot");
    expect(dot).toHaveClass("live-dot--stale");
    expect(dot).toHaveAttribute("aria-label", "Position veraltet");
  });

  it("adds the vehicle's status, coloured by group, and an open Sprechwunsch", () => {
    const el = symbolLabel({
      label: "RK 83/1",
      live: "live",
      vehicle: { status: 3, speechRequest: 0 },
    });
    const badges = [...el.querySelectorAll(".fms-badge")];
    expect(badges.map((b) => b.textContent)).toEqual(["3", "0"]);
    expect(badges[0]).toHaveClass("fms-badge--orange");
    expect(badges[0]).toHaveAttribute("title", "Status 3 – Einsatz übernommen");
    expect(badges[1]).toHaveClass("fms-badge--red");
    expect(badges[1]).toHaveAttribute("title", "Priorisierter Sprechwunsch");
  });

  it("keeps HTML in a Bezeichnung as text", () => {
    const el = symbolLabel({ label: "<b>x</b>", live: "none" });
    expect(el.querySelector("b")).toBeNull();
    expect(el.textContent).toBe("<b>x</b>");
  });

  it("shows the status of a vehicle even without a Bezeichnung", () => {
    const el = symbolLabel({
      label: undefined,
      live: "none",
      vehicle: { status: 2, speechRequest: null },
    });
    expect(el.querySelector(".live-dot")).toBeNull();
    expect(el.textContent).toBe("2");
  });

  it("puts a detail, the vehicles of an Einsatz, on a second line", () => {
    const el = symbolLabel({
      label: "E 3 Verletzter Läufer",
      live: "none",
      detail: "RK 83/1, RK 85/1",
    });
    const detail = el.querySelector(".symbol-label-detail");
    expect(detail).toHaveTextContent("RK 83/1, RK 85/1");
    // Punkt und Bezeichnung bleiben in ihrer eigenen Zeile, nur die Fahrzeuge darunter.
    const row = el.querySelector(".symbol-label-row");
    expect(row?.querySelector(".live-dot")).not.toBeNull();
    expect(row).toHaveTextContent("E 3 Verletzter Läufer");
    expect(row?.contains(detail)).toBe(false);
    expect(el.textContent).toBe("E 3 Verletzter LäuferRK 83/1, RK 85/1");
  });
});
