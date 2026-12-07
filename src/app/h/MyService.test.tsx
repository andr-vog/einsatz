import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/render";
import { MyService, type MyServiceEntryProps } from "./MyService";

const BASE = {
  displayName: "Vico Vogelgesang (STM)",
  username: "STMVicoVogelgesang",
  logout: vi.fn(async () => {}),
  eventsHook: vi.fn(() => ({ connected: true })),
  stepUp: {
    hasTotp: true,
    passkeys: true,
    onPasskeyOptions: vi.fn(async () => ({})),
    onPasskey: vi.fn(async () => ({})),
    onTotp: vi.fn(async () => ({})),
  },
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
      screen.queryByRole("link", { name: "Belegungstafel öffnen" }),
    ).toBeNull();
    expect(
      screen.getByText("Außer dir ist hier niemand eingeteilt."),
    ).toBeVisible();
  });

  it("leads the Führung from the Einteilung to the Lage", () => {
    render(
      <MyService
        {...BASE}
        entries={[
          {
            ...ENTRY,
            assignment: {
              place: "fuehrung",
              placeName: "Führung",
              functionLabel: "Einsatzleitung",
              colleagues: [],
            },
          },
        ]}
      />,
    );
    expect(screen.getByRole("link", { name: "Lage öffnen" })).toHaveAttribute(
      "href",
      "/rahmeneinsaetze/f1",
    );
    expect(
      screen.getByRole("link", { name: /Lageüberblick fürs Handy/ }),
    ).toHaveAttribute("href", "/m/f1");
  });

  it("leads to the own account and lets the Helfer log out", () => {
    render(<MyService {...BASE} entries={[]} />);
    expect(screen.getByRole("link", { name: /Konto/ })).toHaveAttribute(
      "href",
      "/account",
    );
    expect(screen.getByRole("button", { name: "Abmelden" })).toBeVisible();
  });

  it("leads Admin and Führung back to the Lageführung, without the Registrierungs-QR", () => {
    render(<MyService {...BASE} entries={[]} backToLead />);
    expect(screen.getByRole("link", { name: /Lageführung/ })).toHaveAttribute(
      "href",
      "/uebersicht",
    );
    expect(screen.queryByText(/Registrierungs-QR/)).toBeNull();
    expect(
      screen.getByText(/Wirst du in einem Rahmeneinsatz eingeteilt/),
    ).toBeVisible();
  });

  it("leads a UHS-Helfer to the Belegungstafel", () => {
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
        uhs={{ frameOperationId: "f1", open: true, needsTabletPin: false }}
      />,
    );
    expect(
      screen.getByRole("link", { name: "Belegungstafel öffnen" }),
    ).toHaveAttribute("href", "/patienten");
  });

  it("points to the account to set the Tablet-PIN for the UHS-Tablet", () => {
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
        uhs={{ frameOperationId: "f1", open: true, needsTabletPin: true }}
      />,
    );
    expect(
      screen.getByText(/In deiner UHS steht ein UHS-Tablet/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Tablet-PIN setzen" }),
    ).toHaveAttribute("href", "/account");
  });

  it("asks the UHS-Leitung for the second factor before the Belegungstafel", async () => {
    render(
      <MyService
        {...BASE}
        entries={[
          {
            ...ENTRY,
            assignment: {
              place: "uhs",
              placeName: "UHS 1",
              functionLabel: "UHS-Leitung",
              colleagues: [],
            },
          },
        ]}
        uhs={{ frameOperationId: "f1", open: false, needsTabletPin: false }}
      />,
    );
    expect(
      screen.queryByRole("link", { name: "Belegungstafel öffnen" }),
    ).toBeNull();
    expect(screen.getByText(/bestätigst du dich einmal/)).toBeVisible();
    await userEvent.type(
      screen.getByLabelText(/Code aus der Authenticator-App/),
      "123456",
    );
    await userEvent.click(screen.getByRole("button", { name: "Bestätigen" }));
    await waitFor(() =>
      expect(BASE.stepUp.onTotp).toHaveBeenCalledWith("123456"),
    );
  });
});
