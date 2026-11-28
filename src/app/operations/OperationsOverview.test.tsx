import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import {
  type OperationSummary,
  OperationsOverview,
} from "./OperationsOverview";

const noop = async () => ({});

function op(over: Partial<OperationSummary> = {}): OperationSummary {
  return {
    id: "op-1",
    name: "Hochwasser",
    description: null,
    status: "active",
    ...over,
  };
}

describe("OperationsOverview", () => {
  it("links to the Konto page", () => {
    render(<OperationsOverview operations={[]} createAction={noop} />);
    expect(screen.getByRole("link", { name: /Konto/ })).toHaveAttribute(
      "href",
      "/account",
    );
  });

  it("links admins to the Nutzerverwaltung", () => {
    render(<OperationsOverview operations={[]} createAction={noop} isAdmin />);
    expect(
      screen.getByRole("link", { name: /Nutzerverwaltung/ }),
    ).toHaveAttribute("href", "/admin/users");
  });

  it("tells admins what is wrong with Traccar", () => {
    render(
      <OperationsOverview
        operations={[]}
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
      <OperationsOverview
        operations={[]}
        createAction={noop}
        traccarProblem="TRACCAR_USER ist gesetzt, TRACCAR_PASSWORD fehlt."
      />,
    );
    expect(screen.queryByText(/Traccar/)).toBeNull();
  });

  it("links Admin and Führung to the Stammdaten", () => {
    render(<OperationsOverview operations={[]} createAction={noop} canLead />);
    expect(screen.getByRole("link", { name: "Stammdaten" })).toHaveAttribute(
      "href",
      "/admin/stammdaten",
    );
  });

  it("links admins, and only admins, to the Einstellungen", () => {
    const { unmount } = render(
      <OperationsOverview operations={[]} createAction={noop} isAdmin />,
    );
    expect(screen.getByRole("link", { name: "Einstellungen" })).toHaveAttribute(
      "href",
      "/admin/einstellungen",
    );
    unmount();
    render(<OperationsOverview operations={[]} createAction={noop} canLead />);
    expect(screen.queryByRole("link", { name: "Einstellungen" })).toBeNull();
  });

  it("links admins, and only admins, to the Systemprotokoll", () => {
    const { unmount } = render(
      <OperationsOverview operations={[]} createAction={noop} isAdmin />,
    );
    expect(
      screen.getByRole("link", { name: "Systemprotokoll" }),
    ).toHaveAttribute("href", "/admin/systemprotokoll");
    unmount();
    render(<OperationsOverview operations={[]} createAction={noop} canLead />);
    expect(screen.queryByRole("link", { name: "Systemprotokoll" })).toBeNull();
  });

  it("offers nothing to lead unless told the caller may lead", () => {
    render(<OperationsOverview operations={[]} createAction={noop} />);
    expect(screen.queryByRole("button", { name: /Neuer Einsatz/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Stammdaten" })).toBeNull();
  });

  describe("for Mitarbeit", () => {
    const operations = [
      {
        id: "op-1",
        name: "Hochwasser",
        description: null,
        status: "active" as const,
      },
    ];

    it("offers neither the Stammdaten, nor a new Einsatz, nor closing one", () => {
      render(
        <OperationsOverview
          operations={operations}
          createAction={noop}
          canLead={false}
        />,
      );
      expect(screen.queryByRole("link", { name: "Stammdaten" })).toBeNull();
      expect(
        screen.queryByRole("button", { name: /Neuer Einsatz/ }),
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Einsatz-Aktionen" }),
      ).toBeNull();
      expect(
        screen.getByRole("link", { name: /Hochwasser/ }),
      ).toBeInTheDocument();
    });

    it("says when it is assigned to no Einsatz yet", () => {
      render(
        <OperationsOverview
          operations={[]}
          createAction={noop}
          canLead={false}
        />,
      );
      expect(
        screen.getByText("Du bist noch keinem Einsatz zugewiesen."),
      ).toBeInTheDocument();
    });
  });

  it("hides the Nutzerverwaltung link from non-admins", () => {
    render(<OperationsOverview operations={[]} createAction={noop} />);
    expect(
      screen.queryByRole("link", { name: /Nutzerverwaltung/ }),
    ).not.toBeInTheDocument();
  });

  it("logs out from the header", async () => {
    const onLogout = vi.fn(async () => {});
    render(
      <OperationsOverview
        operations={[]}
        createAction={noop}
        onLogout={onLogout}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /Abmelden/ }));
    expect(onLogout).toHaveBeenCalled();
  });

  it("shows an empty state and a way to open a new Einsatz when there are none", () => {
    render(<OperationsOverview operations={[]} createAction={noop} canLead />);
    expect(screen.getByText(/noch kein einsatz/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Neuer Einsatz/ }),
    ).toBeInTheDocument();
  });

  it("lists each Einsatz as a link to its Lageansicht", () => {
    render(
      <OperationsOverview
        operations={[
          op({ id: "a", name: "Hochwasser" }),
          op({ id: "b", name: "Sturm" }),
        ]}
        createAction={noop}
        canLead
      />,
    );
    expect(screen.getByRole("link", { name: /Hochwasser/ })).toHaveAttribute(
      "href",
      "/operations/a",
    );
    expect(screen.getByRole("link", { name: /Sturm/ })).toHaveAttribute(
      "href",
      "/operations/b",
    );
  });

  it('opens a create form when "Neuer Einsatz" is clicked', async () => {
    render(<OperationsOverview operations={[]} createAction={noop} canLead />);
    await userEvent.click(
      screen.getByRole("button", { name: /Neuer Einsatz/ }),
    );
    expect(await screen.findByLabelText(/Bezeichnung/)).toBeInTheDocument();
  });

  it("closes an Einsatz from its per-card menu", async () => {
    const onCloseOperation = vi.fn(async () => ({}));
    render(
      <OperationsOverview
        operations={[op({ id: "a" })]}
        createAction={noop}
        canLead
        onCloseOperation={onCloseOperation}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: /Einsatz-Aktionen/ }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /Abschließen/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Einsatz „Hochwasser“ abschließen",
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abschließen" }),
    );
    expect(onCloseOperation).toHaveBeenCalledWith("a");
  });

  it("offers no deletion of a closed Einsatz, not even to an admin", async () => {
    render(
      <OperationsOverview
        operations={[op({ status: "closed" })]}
        createAction={noop}
        canLead
        isAdmin
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: /Einsatz-Aktionen/ }),
    );
    await screen.findByRole("menuitem", { name: /Wieder öffnen/ });
    expect(
      screen.queryByRole("menuitem", { name: /Einsatz löschen/ }),
    ).toBeNull();
  });

  it("routes each card menu to its own Einsatz", async () => {
    const onReopenOperation = vi.fn(async () => ({}));
    render(
      <OperationsOverview
        operations={[
          op({ id: "a", name: "Hochwasser", status: "closed" }),
          op({ id: "b", name: "Sturm", status: "closed" }),
        ]}
        createAction={noop}
        canLead
        onReopenOperation={onReopenOperation}
      />,
    );
    const sturmCard = screen
      .getByText("Sturm")
      .closest('[class*="Card"]') as HTMLElement;
    await userEvent.click(
      within(sturmCard).getByRole("button", { name: /Einsatz-Aktionen/ }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /Wieder öffnen/ }),
    );
    expect(onReopenOperation).toHaveBeenCalledWith("b");
  });
});
