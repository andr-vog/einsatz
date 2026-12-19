import { describe, expect, it } from "vitest";
import { render, screen, within } from "@/test/render";
import { DataSupply } from "./DataSupply";

const links = () =>
  within(screen.getByRole("navigation", { name: "Datenversorgung" }))
    .getAllByRole("link")
    .map((link) => [
      link.querySelector("p")?.textContent,
      link.getAttribute("href"),
    ]);

describe("DataSupply", () => {
  it("links every area of the administration", () => {
    render(<DataSupply patientDisclosure={false} />);

    expect(links()).toEqual([
      ["Stammdaten", "/admin/stammdaten"],
      ["Helfer", "/admin/helfer"],
      ["Nutzerverwaltung", "/admin/users"],
      ["Einstellungen", "/admin/einstellungen"],
      ["Patientenprotokoll", "/admin/patientenprotokoll"],
      ["Übungen", "/admin/uebungen"],
      ["Systemprotokoll", "/admin/systemprotokoll"],
      ["Aktualisierung", "/admin/aktualisierung"],
    ]);
  });

  it("describes only what the Einstellungen hold", () => {
    render(<DataSupply patientDisclosure={false} />);

    expect(
      screen.getByRole("link", { name: /Einstellungen/ }),
    ).toHaveTextContent("Schlüssel für What3Words und Traccar");
    expect(
      screen.getByRole("link", { name: /Einstellungen/ }),
    ).not.toHaveTextContent("Zwei-Faktor");
  });

  it("adds the Patientenauskunft when the Patientenprotokoll is on", () => {
    render(<DataSupply patientDisclosure />);

    expect(links().at(-1)).toEqual(["Patientenauskunft", "/patientenauskunft"]);
  });
});
