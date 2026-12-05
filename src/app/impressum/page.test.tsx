import { describe, expect, it } from "vitest";
import { expectPublicPage } from "@/test/page-checks";
import { render, screen } from "@/test/render";
import ImpressumPage from "./page";

expectPublicPage(ImpressumPage);

describe("ImpressumPage", () => {
  it("nennt den DRK-Kreisverband mit Anschrift, Vertretung und Register", () => {
    render(<ImpressumPage />);
    expect(screen.getByText("Impressum")).toBeInTheDocument();
    expect(
      screen.getAllByText(/DRK-Kreisverband Ludwigsburg e\.V\./).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText(/Monreposstr\. 53/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Amtsgericht Stuttgart/)).toBeInTheDocument();
    expect(screen.getByText(/VR 200263/)).toBeInTheDocument();
    expect(screen.getByText(/Präsident/)).toBeInTheDocument();
    expect(screen.queryByText(/Jorgen|Hamburg/)).toBeNull();
  });

  it("verlinkt die Kontakt-E-Mail als mailto", () => {
    render(<ImpressumPage />);
    expect(
      screen.getByRole("link", { name: "info@drk-ludwigsburg.de" }),
    ).toHaveAttribute("href", "mailto:info@drk-ludwigsburg.de");
  });

  it("verweist auf die Datenschutzerklärung", () => {
    render(<ImpressumPage />);
    expect(
      screen.getByRole("link", { name: "Datenschutzerklärung" }),
    ).toHaveAttribute("href", "/datenschutz");
  });
});
