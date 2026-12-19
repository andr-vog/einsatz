import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import { StartPage, type StartPageProps } from "./StartPage";

function setup(over: Partial<StartPageProps> = {}) {
  const props: StartPageProps = {
    canLead: true,
    running: [],
    createSingleAction: vi.fn(async () => ({})),
    locateSite: vi.fn(async () => ({ error: "x" })),
    prepareAction: vi.fn(async () => ({})),
    ...over,
  };
  render(<StartPage {...props} />);
  return props;
}

const tiles = () =>
  within(screen.getByRole("navigation", { name: "Schnellstart" }))
    .getAllByRole("button")
    .concat(
      within(
        screen.getByRole("navigation", { name: "Schnellstart" }),
      ).getAllByRole("link"),
    )
    .map((tile) => tile.textContent);

describe("StartPage", () => {
  it("is called Übersicht, like the button that leads here", () => {
    setup();

    expect(
      screen.getByRole("heading", { level: 1, name: "Übersicht" }),
    ).toBeVisible();
  });

  it("opens the Lagekarte in a second window", async () => {
    const mapWindow = {
      location: { href: "about:blank" },
      focus: vi.fn(),
    };
    const open = vi
      .spyOn(window, "open")
      .mockReturnValue(mapWindow as unknown as Window);
    setup();

    await userEvent.click(
      screen.getByRole("button", { name: "Lagekarte in zweitem Fenster" }),
    );

    expect(open).toHaveBeenCalledWith("", "einsatz-karte");
    expect(mapWindow.location.href).toBe("/karte");
    open.mockRestore();
  });

  it("opens the Dashboard in another window", async () => {
    const dashboardWindow = {
      location: { href: "about:blank" },
      focus: vi.fn(),
    };
    const open = vi
      .spyOn(window, "open")
      .mockReturnValue(dashboardWindow as unknown as Window);
    setup();

    await userEvent.click(
      screen.getByRole("button", { name: "Dashboard in weiterem Fenster" }),
    );

    expect(open).toHaveBeenCalledWith("", "einsatz-dashboard");
    expect(dashboardWindow.location.href).toBe("/dashboard");
    open.mockRestore();
  });

  it("marks the start of this tab as made", () => {
    sessionStorage.clear();
    setup();
    expect(sessionStorage.getItem("einsatz:startGewaehlt")).toBe("1");
  });

  it("lets an admin open the Datenversorgung", () => {
    setup({ isAdmin: true });
    expect(
      screen.getByRole("link", { name: "Datenversorgung öffnen" }),
    ).toHaveAttribute("href", "/admin");
  });

  it("lets Admin and Führung manage the Helfer", () => {
    setup();
    expect(screen.getByRole("link", { name: "Helfer" })).toHaveAttribute(
      "href",
      "/admin/helfer",
    );
  });

  it("offers a Führungsassistenz no Helfer", () => {
    setup({ canLead: false });
    expect(screen.queryByRole("link", { name: "Helfer" })).toBeNull();
  });

  it("offers others no Datenversorgung", () => {
    setup();
    expect(screen.queryByRole("link", { name: /Datenversorgung/ })).toBeNull();
  });

  it("leads back to the Lagekarte and to the own account", () => {
    setup();
    expect(screen.getByRole("link", { name: "Lagekarte" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.getByRole("link", { name: "Konto" })).toHaveAttribute(
      "href",
      "/account",
    );
    expect(screen.queryByRole("link", { name: "Mein Dienst" })).toBeNull();
  });

  it("leads a Helfer in the Führung back to Mein Dienst instead of the Lagekarte", () => {
    setup({ myService: "instead" });
    expect(screen.queryByRole("link", { name: "Lagekarte" })).toBeNull();
    expect(screen.getByRole("link", { name: "Mein Dienst" })).toHaveAttribute(
      "href",
      "/h",
    );
  });

  it("offers Admin and Führung Mein Dienst beside the Lagekarte", () => {
    setup({ myService: "also" });
    expect(screen.getByRole("link", { name: "Lagekarte" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Mein Dienst" })).toHaveAttribute(
      "href",
      "/h",
    );
  });

  it("shows an admin the notices it is given", () => {
    setup({
      adminNotices: { locked: [], ownPasskeyMissing: true, setupLinksUsed: [] },
    });
    expect(screen.getByText("Noch kein Passkey")).toBeVisible();
  });

  it("shows no notices without them", () => {
    setup();
    expect(screen.queryByText("Noch kein Passkey")).toBeNull();
  });

  it("offers Admin and Führung all three tiles", () => {
    setup();
    expect(tiles()).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Einsatz anlegen"),
        expect.stringContaining("Dienst vorbereiten"),
        expect.stringContaining("Rahmeneinsätze"),
      ]),
    );
    expect(
      screen.getByRole("link", { name: /Rahmeneinsätze/ }),
    ).toHaveAttribute("href", "/rahmeneinsaetze");
  });

  it("offers a Führungsassistenz only the Rahmeneinsätze", () => {
    setup({ canLead: false });
    expect(
      screen.queryByRole("button", { name: /Einsatz anlegen/ }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Dienst vorbereiten/ }),
    ).toBeNull();
    expect(screen.getByRole("link", { name: /Rahmeneinsätze/ })).toBeVisible();
  });

  it("opens „Einsatz anlegen“ and „Dienst vorbereiten“ in a dialog", async () => {
    setup();
    await userEvent.click(
      screen.getByRole("button", { name: /Einsatz anlegen/ }),
    );
    const single = await screen.findByRole("dialog", {
      name: "Einsatz anlegen",
    });
    expect(within(single).getByLabelText("Stichwort")).toBeVisible();
    await userEvent.click(
      within(single).getByRole("button", { name: "Abbrechen" }),
    );

    await userEvent.click(
      screen.getByRole("button", { name: /Dienst vorbereiten/ }),
    );
    const prepare = await screen.findByRole("dialog", {
      name: "Dienst vorbereiten",
    });
    expect(within(prepare).getByLabelText(/Geplanter Beginn/)).toBeVisible();
  });

  it("marks a running exercise", () => {
    setup({
      running: [
        {
          id: "u",
          name: "Übung Hochwasser",
          status: "active",
          kind: "frame",
          exercise: true,
        },
        { id: "b", name: "Marathon", status: "active", kind: "frame" },
      ],
    });
    expect(
      within(screen.getByRole("link", { name: /Übung Hochwasser/ })).getByText(
        "Übung",
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("link", { name: /Marathon/ })).queryByText(
        "Übung",
      ),
    ).toBeNull();
  });

  it("lists the running Einzel- and Rahmeneinsätze and the Vorbereitungen as links", () => {
    setup({
      running: [
        { id: "a", name: "Brand Gartenhaus", status: "active", kind: "single" },
        { id: "b", name: "Marathon", status: "active", kind: "frame" },
        {
          id: "c",
          name: "Weihnachtsmarkt",
          status: "planned",
          kind: "frame",
          plannedStart: "2026-12-05T07:00:00.000Z",
        },
      ],
    });

    const running = within(screen.getByRole("region", { name: "Laufend" }));
    expect(
      running.getByRole("link", { name: /Brand Gartenhaus/ }),
    ).toHaveAttribute("href", "/rahmeneinsaetze/a");
    expect(
      within(running.getByRole("link", { name: /Brand Gartenhaus/ })).getByText(
        "Einzeleinsatz",
      ),
    ).toBeInTheDocument();
    expect(running.getByRole("link", { name: /Marathon/ })).toBeInTheDocument();
    const planned = within(
      screen.getByRole("region", { name: "In Vorbereitung" }),
    );
    expect(
      planned.getByRole("link", { name: /Weihnachtsmarkt/ }),
    ).toHaveTextContent("Beginn Sa., 05.12.2026, 08:00");
  });

  it("says when nothing is running", () => {
    setup();
    expect(screen.getByText("Gerade läuft kein Einsatz.")).toBeInTheDocument();
  });
});
