import { describe, expect, it } from "vitest";
import { render, screen } from "@/test/render";
import { SystemLogPanel } from "./SystemLogPanel";

describe("SystemLogPanel", () => {
  it("shows each entry with time in Berlin, Nutzer and shortened IP address", () => {
    render(
      <SystemLogPanel
        entries={[
          {
            id: "1",
            occurredAt: "2026-11-28T12:00:00Z",
            actor: "anna",
            text: "Anmeldung von „anna“ mit Passwort",
            ip: "192.168.17.0",
          },
          {
            id: "2",
            occurredAt: "2026-11-28T12:01:00Z",
            actor: null,
            text: "Anmeldung mit unbekanntem Nutzernamen fehlgeschlagen",
            ip: null,
          },
        ]}
      />,
    );
    const rows = screen.getAllByRole("row").map((r) => r.textContent);
    expect(rows).toEqual([
      "ZeitEreignisNutzerIP-Netz",
      "28.11.26, 13:00:00Anmeldung von „anna“ mit Passwortanna192.168.17.0",
      "28.11.26, 13:01:00Anmeldung mit unbekanntem Nutzernamen fehlgeschlagen––",
    ]);
  });

  it("says when there is nothing yet", () => {
    render(<SystemLogPanel entries={[]} />);
    expect(screen.getByText("Noch keine Einträge.")).toBeInTheDocument();
  });
});
