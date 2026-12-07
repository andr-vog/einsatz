import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import { MobileFrameOperationList } from "./MobileFrameOperationList";

const running = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Stadtlauf",
  startedAt: new Date("2026-10-01T06:30:00Z"),
  closedAt: null,
  openIncidents: 2,
  exercise: false,
};
const closed = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Hochwasser",
  startedAt: new Date("2026-09-30T10:00:00Z"),
  closedAt: new Date("2026-09-30T18:15:00Z"),
  openIncidents: 0,
  exercise: false,
};

describe("MobileFrameOperationList", () => {
  it("links each Rahmeneinsatz to its mobile page with its open Einsätze", () => {
    render(
      <MobileFrameOperationList
        username="el-mobil"
        frameOperations={[running, closed]}
        logout={vi.fn()}
      />,
    );

    const link = screen.getByRole("link", { name: /Stadtlauf/ });
    expect(link).toHaveAttribute("href", `/m/${running.id}`);
    expect(within(link).getByText("2 offene Einsätze")).toBeInTheDocument();
    expect(within(link).getByText("seit 01.10.26, 08:30")).toBeInTheDocument();

    const old = screen.getByRole("link", { name: /Hochwasser/ });
    expect(
      within(old).getByText("abgeschlossen 30.09.26, 20:15"),
    ).toBeInTheDocument();
  });

  it("marks an exercise", () => {
    render(
      <MobileFrameOperationList
        username="el-mobil"
        frameOperations={[{ ...running, exercise: true }, closed]}
        logout={vi.fn()}
      />,
    );
    expect(
      within(screen.getByRole("link", { name: /Stadtlauf/ })).getByText(
        "Übung",
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("link", { name: /Hochwasser/ })).queryByText(
        "Übung",
      ),
    ).toBeNull();
  });

  it("says one open Einsatz in the singular", () => {
    render(
      <MobileFrameOperationList
        username="el-mobil"
        frameOperations={[{ ...running, openIncidents: 1 }]}
        logout={vi.fn()}
      />,
    );
    expect(screen.getByText("1 offener Einsatz")).toBeInTheDocument();
  });

  it("says so when nothing is running, and offers to sign out", () => {
    render(
      <MobileFrameOperationList
        username="el-mobil"
        frameOperations={[]}
        logout={vi.fn()}
      />,
    );
    expect(screen.getByText("Zurzeit läuft kein Einsatz.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Abmelden" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/el-mobil/)).toBeInTheDocument();
  });

  it("leads everyone but Einsatzleiter mobil back home, without the 12 hours", () => {
    render(
      <MobileFrameOperationList
        username="STMLeaLang"
        frameOperations={[]}
        logout={vi.fn()}
        home={{ href: "/h", label: "Zu Mein Dienst" }}
      />,
    );
    expect(
      screen.getByRole("link", { name: "Zu Mein Dienst" }),
    ).toHaveAttribute("href", "/h");
    expect(screen.queryByText(/12 Stunden/)).toBeNull();
  });
});
