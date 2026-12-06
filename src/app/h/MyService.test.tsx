import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { MyService } from "./MyService";

const BASE = {
  displayName: "Vico Vogelgesang (STM)",
  username: "STMVicoVogelgesang",
  logout: vi.fn(async () => {}),
};

describe("MyService", () => {
  it("explains the Registrierungs-QR while the Helfer is in no Dienst", () => {
    render(<MyService {...BASE} present={[]} />);
    expect(screen.getByText("Du bist gerade in keinem Dienst.")).toBeVisible();
    expect(screen.getByText(/Registrierungs-QR/)).toBeVisible();
  });

  it("names the Dienste the Helfer is present in", () => {
    render(
      <MyService
        {...BASE}
        present={[
          { id: "f1", name: "Stadtlauf", since: "2026-12-06T08:00:00.000Z" },
        ]}
      />,
    );
    expect(screen.getByText("Stadtlauf")).toBeVisible();
    expect(screen.getByText(/Anwesend seit/)).toBeVisible();
  });

  it("leads to the own account and lets the Helfer log out", () => {
    render(<MyService {...BASE} present={[]} />);
    expect(screen.getByRole("link", { name: /Konto/ })).toHaveAttribute(
      "href",
      "/account",
    );
    expect(screen.getByRole("button", { name: "Abmelden" })).toBeVisible();
  });
});
