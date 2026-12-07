import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { MyService, type MyServiceEntryProps } from "./MyService";

const BASE = {
  displayName: "Vico Vogelgesang (STM)",
  username: "STMVicoVogelgesang",
  logout: vi.fn(async () => {}),
  eventsHook: vi.fn(() => ({ connected: true })),
};

const ENTRY: MyServiceEntryProps = {
  frameOperationId: "f1",
  frameOperationName: "Stadtlauf",
  since: "2026-12-06T08:00:00.000Z",
  assignment: null,
  note: null,
};

const ON_RTW: MyServiceEntryProps = {
  ...ENTRY,
  assignment: {
    place: "fahrzeug",
    placeName: "RTW 1/83-1",
    functionLabel: "Helfer",
    colleagues: [{ name: "Lea Lang (STM)", functionLabel: "Fahrzeugführer" }],
  },
  note: "Kanal 2\nTreffpunkt Rathaus",
};

describe("MyService", () => {
  it("explains the Registrierungs-QR while the Helfer is in no Dienst", () => {
    render(<MyService {...BASE} entries={[]} />);
    expect(screen.getByText("Du bist gerade in keinem Dienst.")).toBeVisible();
    expect(screen.getByText(/Registrierungs-QR/)).toBeVisible();
  });

  it("names the Dienste the Helfer is present in until the Führung assigns them", () => {
    render(<MyService {...BASE} entries={[ENTRY]} />);
    expect(screen.getByText("Stadtlauf")).toBeVisible();
    expect(screen.getByText(/Anwesend seit/)).toBeVisible();
  });

  it("shows a helper on a vehicle the patients first, then crew and note, live", () => {
    render(
      <MyService
        {...BASE}
        entries={[ON_RTW]}
        patients={{ frameOperationId: "f1", node: <p>Patient erfassen</p> }}
      />,
    );
    expect(screen.getByText(/Stadtlauf/)).toHaveTextContent(
      "Stadtlauf: Helfer auf RTW 1/83-1",
    );
    expect(screen.getByText("Patient erfassen")).toBeVisible();
    expect(screen.getByText("Besatzung")).toBeVisible();
    expect(screen.getByText("Lea Lang (STM)")).toBeVisible();
    expect(screen.getByText(/Fahrzeugführer/)).toBeVisible();
    expect(screen.getByText("Hinweis der Führung")).toBeVisible();
    expect(screen.getByText(/Treffpunkt Rathaus/)).toBeVisible();
    expect(BASE.eventsHook).toHaveBeenCalledWith(
      "/patienten/events",
      expect.any(Function),
    );
  });

  it("shows a helper in a UHS the place, function and colleagues", () => {
    render(
      <MyService
        {...BASE}
        entries={[
          {
            ...ENTRY,
            assignment: {
              place: "uhs",
              placeName: "UHS 1",
              functionLabel: "UHS-Helfer",
              colleagues: [],
            },
          },
        ]}
      />,
    );
    expect(screen.getByRole("heading", { name: "UHS 1" })).toBeVisible();
    expect(screen.getByText("Mit dir in UHS 1")).toBeVisible();
    expect(
      screen.getByText("Außer dir ist hier niemand eingeteilt."),
    ).toBeVisible();
  });

  it("leads to the own account and lets the Helfer log out", () => {
    render(<MyService {...BASE} entries={[]} />);
    expect(screen.getByRole("link", { name: /Konto/ })).toHaveAttribute(
      "href",
      "/account",
    );
    expect(screen.getByRole("button", { name: "Abmelden" })).toBeVisible();
  });
});
