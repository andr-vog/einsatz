import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import {
  type FrameOperationSummary,
  FrameOperationsOverview,
} from "./FrameOperationsOverview";

const noop = async () => ({});

function op(over: Partial<FrameOperationSummary> = {}): FrameOperationSummary {
  return {
    id: "op-1",
    name: "Hochwasser",
    description: null,
    status: "active",
    ...over,
  };
}

describe("FrameOperationsOverview", () => {
  it("links to the Konto page", () => {
    render(
      <FrameOperationsOverview frameOperations={[]} createAction={noop} />,
    );
    expect(screen.getByRole("link", { name: /Konto/ })).toHaveAttribute(
      "href",
      "/account",
    );
  });

  it("links admins to the Nutzerverwaltung", () => {
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        isAdmin
      />,
    );
    expect(
      screen.getByRole("link", { name: /Nutzerverwaltung/ }),
    ).toHaveAttribute("href", "/admin/users");
  });

  it("tells admins what is wrong with Traccar", () => {
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        isAdmin
        traccarProblem="Traccar ist nicht erreichbar, es kommen keine Positionen an: Traccar-Anmeldung abgelehnt (400)."
      />,
    );
    expect(screen.getByRole("alert")).toContainElement(
      screen.getByText(
        "Traccar ist nicht erreichbar, es kommen keine Positionen an: Traccar-Anmeldung abgelehnt (400).",
      ),
    );
  });

  it("keeps the Traccar hint from non-admins", () => {
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        traccarProblem="TRACCAR_USER ist gesetzt, TRACCAR_PASSWORD fehlt."
      />,
    );
    expect(screen.queryByText(/Traccar/)).toBeNull();
  });

  it("links Admin and Führung to the Stammdaten", () => {
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        canLead
      />,
    );
    expect(screen.getByRole("link", { name: "Stammdaten" })).toHaveAttribute(
      "href",
      "/admin/stammdaten",
    );
  });

  it("links admins, and only admins, to the Einstellungen", () => {
    const { unmount } = render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        isAdmin
      />,
    );
    expect(screen.getByRole("link", { name: "Einstellungen" })).toHaveAttribute(
      "href",
      "/admin/einstellungen",
    );
    unmount();
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        canLead
      />,
    );
    expect(screen.queryByRole("link", { name: "Einstellungen" })).toBeNull();
  });

  it("links admins, and only admins, to the Systemprotokoll", () => {
    const { unmount } = render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        isAdmin
      />,
    );
    expect(
      screen.getByRole("link", { name: "Systemprotokoll" }),
    ).toHaveAttribute("href", "/admin/systemprotokoll");
    unmount();
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        canLead
      />,
    );
    expect(screen.queryByRole("link", { name: "Systemprotokoll" })).toBeNull();
  });

  it("offers nothing to lead unless told the caller may lead", () => {
    render(
      <FrameOperationsOverview frameOperations={[]} createAction={noop} />,
    );
    expect(
      screen.queryByRole("button", { name: /Neuer Rahmeneinsatz/ }),
    ).toBeNull();
    expect(screen.queryByRole("link", { name: "Stammdaten" })).toBeNull();
  });

  describe("for Mitarbeit", () => {
    const frameOperations = [
      {
        id: "op-1",
        name: "Hochwasser",
        description: null,
        status: "active" as const,
      },
    ];

    it("offers neither the Stammdaten, nor a new Rahmeneinsatz, nor closing one", () => {
      render(
        <FrameOperationsOverview
          frameOperations={frameOperations}
          createAction={noop}
          canLead={false}
        />,
      );
      expect(screen.queryByRole("link", { name: "Stammdaten" })).toBeNull();
      expect(
        screen.queryByRole("button", { name: /Neuer Rahmeneinsatz/ }),
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Rahmeneinsatz-Aktionen" }),
      ).toBeNull();
      expect(
        screen.getByRole("link", { name: /Hochwasser/ }),
      ).toBeInTheDocument();
    });

    it("says when it is assigned to no Rahmeneinsatz yet", () => {
      render(
        <FrameOperationsOverview
          frameOperations={[]}
          createAction={noop}
          canLead={false}
        />,
      );
      expect(
        screen.getByText("Du bist noch keinem Rahmeneinsatz zugewiesen."),
      ).toBeInTheDocument();
    });
  });

  it("hides the Nutzerverwaltung link from non-admins", () => {
    render(
      <FrameOperationsOverview frameOperations={[]} createAction={noop} />,
    );
    expect(
      screen.queryByRole("link", { name: /Nutzerverwaltung/ }),
    ).not.toBeInTheDocument();
  });

  it("logs out from the header", async () => {
    const onLogout = vi.fn(async () => {});
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        onLogout={onLogout}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /Abmelden/ }));
    expect(onLogout).toHaveBeenCalled();
  });

  it("shows an empty state and a way to open a new Rahmeneinsatz when there are none", () => {
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        canLead
      />,
    );
    expect(screen.getByText(/noch kein rahmeneinsatz/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Neuer Rahmeneinsatz/ }),
    ).toBeInTheDocument();
  });

  it("lists each Rahmeneinsatz as a link to its Lageansicht", () => {
    render(
      <FrameOperationsOverview
        frameOperations={[
          op({ id: "a", name: "Hochwasser" }),
          op({ id: "b", name: "Sturm" }),
        ]}
        createAction={noop}
        canLead
      />,
    );
    expect(screen.getByRole("link", { name: /Hochwasser/ })).toHaveAttribute(
      "href",
      "/rahmeneinsaetze/a",
    );
    expect(screen.getByRole("link", { name: /Sturm/ })).toHaveAttribute(
      "href",
      "/rahmeneinsaetze/b",
    );
  });

  it('opens a create form when "Neuer Rahmeneinsatz" is clicked', async () => {
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        canLead
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: /Neuer Rahmeneinsatz/ }),
    );
    expect(await screen.findByLabelText(/Bezeichnung/)).toBeInTheDocument();
  });

  it("closes an Rahmeneinsatz from its per-card menu", async () => {
    const onCloseFrameOperation = vi.fn(async () => ({}));
    render(
      <FrameOperationsOverview
        frameOperations={[op({ id: "a" })]}
        createAction={noop}
        canLead
        onCloseFrameOperation={onCloseFrameOperation}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: /Rahmeneinsatz-Aktionen/ }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /Abschließen/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Rahmeneinsatz „Hochwasser“ abschließen",
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abschließen" }),
    );
    expect(onCloseFrameOperation).toHaveBeenCalledWith("a");
  });

  it("names the open Einsätze in the confirmation of closing", async () => {
    render(
      <FrameOperationsOverview
        frameOperations={[op({ id: "a", openIncidents: ["E 1 Läufer"] })]}
        createAction={noop}
        canLead
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: /Rahmeneinsatz-Aktionen/ }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /Abschließen/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Rahmeneinsatz „Hochwasser“ abschließen",
    });
    expect(within(dialog).getByRole("listitem")).toHaveTextContent(
      "E 1 Läufer",
    );
  });

  it("offers no deletion of a closed Rahmeneinsatz, not even to an admin", async () => {
    render(
      <FrameOperationsOverview
        frameOperations={[op({ status: "closed" })]}
        createAction={noop}
        canLead
        isAdmin
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: /Rahmeneinsatz-Aktionen/ }),
    );
    await screen.findByRole("menuitem", { name: /Wieder öffnen/ });
    expect(
      screen.queryByRole("menuitem", { name: /Rahmeneinsatz löschen/ }),
    ).toBeNull();
  });

  it("routes each card menu to its own Rahmeneinsatz", async () => {
    const onReopenFrameOperation = vi.fn(async () => ({}));
    render(
      <FrameOperationsOverview
        frameOperations={[
          op({ id: "a", name: "Hochwasser", status: "closed" }),
          op({ id: "b", name: "Sturm", status: "closed" }),
        ]}
        createAction={noop}
        canLead
        onReopenFrameOperation={onReopenFrameOperation}
      />,
    );
    const sturmCard = screen
      .getByText("Sturm")
      .closest('[class*="Card"]') as HTMLElement;
    await userEvent.click(
      within(sturmCard).getByRole("button", { name: /Rahmeneinsatz-Aktionen/ }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /Wieder öffnen/ }),
    );
    expect(onReopenFrameOperation).toHaveBeenCalledWith("b");
  });
});
