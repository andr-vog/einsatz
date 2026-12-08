import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { AppFooter, isFullscreenMapPath } from "./AppFooter";

const usePathname = vi.fn<() => string | null>();
vi.mock("next/navigation", () => ({
  usePathname: () => usePathname(),
}));

describe("isFullscreenMapPath", () => {
  it("erkennt Lageansicht und Ansichtslink", () => {
    expect(isFullscreenMapPath("/rahmeneinsaetze/abc")).toBe(true);
    expect(isFullscreenMapPath("/device/tok123")).toBe(false);
    expect(isFullscreenMapPath("/view/tok123")).toBe(true);
  });

  it("lässt Nicht-Kartenseiten unberührt", () => {
    expect(isFullscreenMapPath("/rahmeneinsaetze")).toBe(false);
    expect(isFullscreenMapPath("/account")).toBe(false);
    expect(isFullscreenMapPath("/login")).toBe(false);
    expect(isFullscreenMapPath(null)).toBe(false);
  });
});

describe("AppFooter", () => {
  it("verlinkt Impressum und Datenschutzerklärung auf Nicht-Kartenseiten", () => {
    usePathname.mockReturnValue("/rahmeneinsaetze");
    render(<AppFooter />);
    expect(screen.getByRole("link", { name: "Impressum" })).toHaveAttribute(
      "href",
      "/impressum",
    );
    expect(
      screen.getByRole("link", { name: "Datenschutzerklärung" }),
    ).toHaveAttribute("href", "/datenschutz");
  });

  it("bietet auf jeder Nicht-Kartenseite den Umschalter für die Darstellung", () => {
    usePathname.mockReturnValue("/login");
    render(<AppFooter />);
    expect(
      screen.getByRole("button", { name: "Darstellung" }),
    ).toBeInTheDocument();
  });

  it("wird auf der Vollbild-Karte nicht gerendert", () => {
    usePathname.mockReturnValue("/rahmeneinsaetze/abc");
    render(<AppFooter />);
    expect(screen.queryByRole("link", { name: "Impressum" })).toBeNull();
  });
});
