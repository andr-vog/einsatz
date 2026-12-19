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
    number: "2026-001",
    name: "Hochwasser",
    description: null,
    status: "active",
    ...over,
  };
}

describe("FrameOperationsOverview", () => {
  it("shows the number of a Rahmeneinsatz before its name", () => {
    render(
      <FrameOperationsOverview
        frameOperations={[op({ number: "2026-014" })]}
        createAction={noop}
      />,
    );
    expect(
      screen.getByRole("link", { name: /2026-014\s*Hochwasser/ }),
    ).toBeInTheDocument();
  });

  it("leads back to the Lageführung", () => {
    render(
      <FrameOperationsOverview frameOperations={[]} createAction={noop} />,
    );
    expect(screen.getByRole("link", { name: /Lageführung/ })).toHaveAttribute(
      "href",
      "/uebersicht",
    );
  });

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

  it("tells admins that What3Words is not set up", () => {
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        isAdmin
        what3wordsProblem="What3Words ist nicht eingerichtet: W3W_API_KEY fehlt. Alles andere funktioniert ohne."
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "What3Words ist nicht eingerichtet: W3W_API_KEY fehlt.",
    );
  });

  it("keeps the What3Words hint from non-admins", () => {
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        what3wordsProblem="What3Words ist nicht eingerichtet: W3W_API_KEY fehlt."
      />,
    );
    expect(screen.queryByText(/What3Words/)).toBeNull();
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
    expect(screen.getByRole("link", { name: "Helfer" })).toHaveAttribute(
      "href",
      "/admin/helfer",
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

  it("links admins, and only admins, to the Aktualisierung", () => {
    const { unmount } = render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        isAdmin
      />,
    );
    expect(
      screen.getByRole("link", { name: "Aktualisierung" }),
    ).toHaveAttribute("href", "/admin/aktualisierung");
    unmount();
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        canLead
      />,
    );
    expect(screen.queryByRole("link", { name: "Aktualisierung" })).toBeNull();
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

  it("links admins, and only admins, to the Patientenprotokoll templates", () => {
    const { unmount } = render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        isAdmin
      />,
    );
    expect(
      screen.getByRole("link", { name: "Patientenprotokoll" }),
    ).toHaveAttribute("href", "/admin/patientenprotokoll");
    unmount();
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        canLead
      />,
    );
    expect(
      screen.queryByRole("link", { name: "Patientenprotokoll" }),
    ).toBeNull();
  });

  it("links admin and Führung to the Patientenauskunft once the Patientenprotokoll is set up", () => {
    const { unmount } = render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        canLead
        patientDisclosure
      />,
    );
    expect(
      screen.getByRole("link", { name: "Patientenauskunft" }),
    ).toHaveAttribute("href", "/patientenauskunft");
    unmount();
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        canLead
      />,
    );
    expect(
      screen.queryByRole("link", { name: "Patientenauskunft" }),
    ).toBeNull();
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

  describe("for a Führungsassistenz", () => {
    const frameOperations = [
      {
        id: "op-1",
        number: "2026-001",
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
      expect(screen.queryByRole("link", { name: "Helfer" })).toBeNull();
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

  it("offers to mail the archive right after closing, even though the card moves to Abgeschlossen", async () => {
    const onSend = vi.fn(async () => ({}));
    const archiveMail = {
      preset: { recipients: ["leitung@example.org"], suggestions: [] },
      onSend,
    };
    const onCloseFrameOperation = vi.fn(async () => {
      view.rerender(
        <FrameOperationsOverview
          frameOperations={[
            op({ id: "a", status: "closed", hasArchive: true }),
          ]}
          createAction={noop}
          canLead
          archiveMail={archiveMail}
        />,
      );
      return {};
    });
    const view = render(
      <FrameOperationsOverview
        frameOperations={[op({ id: "a" })]}
        createAction={noop}
        canLead
        onCloseFrameOperation={onCloseFrameOperation}
        archiveMail={archiveMail}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: /Rahmeneinsatz-Aktionen/ }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /Abschließen/ }),
    );
    await userEvent.click(
      within(
        await screen.findByRole("dialog", {
          name: "Rahmeneinsatz „Hochwasser“ abschließen",
        }),
      ).getByRole("button", { name: "Abschließen" }),
    );

    const mail = await screen.findByRole("dialog", {
      name: "Archiv per E-Mail senden",
    });
    expect(within(mail).getByLabelText("Betreff")).toHaveValue(
      "Einsatzarchiv 2026-001 Hochwasser",
    );
    await userEvent.click(within(mail).getByRole("button", { name: "Senden" }));
    expect(onSend).toHaveBeenCalledWith("a", {
      recipients: ["leitung@example.org"],
      subject: "Einsatzarchiv 2026-001 Hochwasser",
      text: expect.any(String),
    });
  });

  it("asks nothing after closing when mailing is not set up", async () => {
    render(
      <FrameOperationsOverview
        frameOperations={[op({ id: "a", status: "closed", hasArchive: true })]}
        createAction={noop}
        canLead
      />,
    );
    expect(
      screen.queryByRole("button", { name: /Rahmeneinsatz-Aktionen/ }),
    ).toBeNull();
  });

  it("tells admins, and only admins, what is wrong with the SMTP settings", () => {
    const problem =
      "Der Versand per E-Mail ist falsch eingerichtet und bleibt aus: SMTP_FROM (Absender) fehlt.";
    const view = render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        isAdmin
        mailProblem={problem}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(problem);
    view.unmount();
    render(
      <FrameOperationsOverview
        frameOperations={[]}
        createAction={noop}
        mailProblem={problem}
      />,
    );
    expect(screen.queryByText(problem)).toBeNull();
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
    await screen.findByRole("menuitem", { name: /Archiv erzeugen/ });
    expect(
      screen.queryByRole("menuitem", { name: /Rahmeneinsatz löschen/ }),
    ).toBeNull();
  });

  it("links the archive of a closed Rahmeneinsatz for download, also for a Führungsassistenz", () => {
    render(
      <FrameOperationsOverview
        frameOperations={[op({ id: "a", status: "closed", hasArchive: true })]}
        createAction={noop}
      />,
    );
    const link = screen.getByRole("link", { name: "Archiv (PDF/A)" });
    expect(link).toHaveAttribute("href", "/rahmeneinsaetze/a/archiv");
    expect(link).toHaveAttribute("download");
  });

  it("offers no archive before there is one", () => {
    render(
      <FrameOperationsOverview
        frameOperations={[op({ status: "closed" })]}
        createAction={noop}
      />,
    );
    expect(screen.queryByRole("link", { name: "Archiv (PDF/A)" })).toBeNull();
  });

  it("routes each card menu to its own Rahmeneinsatz", async () => {
    const onCreateArchive = vi.fn(async () => ({}));
    render(
      <FrameOperationsOverview
        frameOperations={[
          op({ id: "a", name: "Hochwasser", status: "closed" }),
          op({ id: "b", name: "Sturm", status: "closed" }),
        ]}
        createAction={noop}
        canLead
        onCreateArchive={onCreateArchive}
      />,
    );
    const sturmCard = screen
      .getByText("Sturm")
      .closest('[class*="Card"]') as HTMLElement;
    await userEvent.click(
      within(sturmCard).getByRole("button", { name: /Rahmeneinsatz-Aktionen/ }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /Archiv erzeugen/ }),
    );
    expect(onCreateArchive).toHaveBeenCalledWith("b");
  });

  describe("with Vorbereitungen", () => {
    const groups = () =>
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    const namesIn = (group: string) =>
      within(screen.getByRole("region", { name: group }))
        .getAllByRole("link")
        .map((link) => link.querySelector("p")?.textContent);

    it("groups the Rahmeneinsätze into In Vorbereitung, Aktiv and Abgeschlossen", () => {
      render(
        <FrameOperationsOverview
          frameOperations={[
            op({ id: "a", name: "Hochwasser", status: "active" }),
            op({ id: "c", name: "Sturm", status: "closed" }),
            op({
              id: "p",
              name: "Weihnachtsmarkt",
              status: "planned",
              plannedStart: "2026-12-05T07:00:00.000Z",
            }),
          ]}
          createAction={noop}
        />,
      );
      expect(groups()).toEqual(["In Vorbereitung", "Aktiv", "Abgeschlossen"]);
      expect(namesIn("In Vorbereitung")).toEqual(["Weihnachtsmarkt"]);
      expect(namesIn("Aktiv")).toEqual(["Hochwasser"]);
      expect(namesIn("Abgeschlossen")).toEqual(["Sturm"]);
    });

    it("leaves out empty groups", () => {
      render(
        <FrameOperationsOverview
          frameOperations={[op({ status: "active" })]}
          createAction={noop}
        />,
      );
      expect(groups()).toEqual(["Aktiv"]);
    });

    it("sorts the Vorbereitungen by geplanter Beginn, those without last", () => {
      render(
        <FrameOperationsOverview
          frameOperations={[
            op({ id: "1", name: "Ohne", status: "planned" }),
            op({
              id: "2",
              name: "Silvester",
              status: "planned",
              plannedStart: "2026-12-31T17:00:00.000Z",
            }),
            op({
              id: "3",
              name: "Weihnachtsmarkt",
              status: "planned",
              plannedStart: "2026-12-05T07:00:00.000Z",
            }),
          ]}
          createAction={noop}
        />,
      );
      expect(namesIn("In Vorbereitung")).toEqual([
        "Weihnachtsmarkt",
        "Silvester",
        "Ohne",
      ]);
    });

    it("shows the geplanter Beginn on the Berlin clock and the status", () => {
      render(
        <FrameOperationsOverview
          frameOperations={[
            op({
              status: "planned",
              plannedStart: "2026-12-05T07:00:00.000Z",
            }),
          ]}
          createAction={noop}
        />,
      );
      const group = screen.getByRole("region", { name: "In Vorbereitung" });
      expect(group).toHaveTextContent("Beginn Sa., 05.12.2026, 08:00");
      expect(group).toHaveTextContent("in Vorbereitung");
    });

    it("marks a Rahmeneinsatz that was nicht durchgeführt", () => {
      render(
        <FrameOperationsOverview
          frameOperations={[op({ status: "closed", notConducted: true })]}
          createAction={noop}
        />,
      );
      const group = screen.getByRole("region", { name: "Abgeschlossen" });
      expect(group).toHaveTextContent("nicht durchgeführt");
      expect(group).not.toHaveTextContent(/^abgeschlossen$/);
    });

    it("lets Admin and Führung prepare a Dienst", async () => {
      const prepareAction = vi.fn(async () => ({}));
      render(
        <FrameOperationsOverview
          frameOperations={[]}
          createAction={noop}
          prepareAction={prepareAction}
          canLead
        />,
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Dienst vorbereiten" }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Dienst vorbereiten",
      });
      expect(within(dialog).getByLabelText(/Geplanter Beginn/)).toBeVisible();
    });

    it("offers a Führungsassistenz no way to prepare a Dienst", () => {
      render(
        <FrameOperationsOverview frameOperations={[]} createAction={noop} />,
      );
      expect(
        screen.queryByRole("button", { name: "Dienst vorbereiten" }),
      ).toBeNull();
    });

    it("opens a Vorbereitung and marks one as nicht durchgeführt from its card menu", async () => {
      const onOpenService = vi.fn(async () => ({}));
      const onMarkNotConducted = vi.fn(async () => ({}));
      render(
        <FrameOperationsOverview
          frameOperations={[op({ id: "p", status: "planned" })]}
          createAction={noop}
          canLead
          onOpenService={onOpenService}
          onMarkNotConducted={onMarkNotConducted}
        />,
      );
      for (const [item, title] of [
        ["Dienst eröffnen", "Dienst „Hochwasser“ eröffnen"],
        ["Nicht durchgeführt", "Dienst „Hochwasser“ nicht durchgeführt"],
      ]) {
        await userEvent.click(
          screen.getByRole("button", { name: /Rahmeneinsatz-Aktionen/ }),
        );
        await userEvent.click(
          await screen.findByRole("menuitem", { name: item }),
        );
        const dialog = await screen.findByRole("dialog", { name: title });
        await userEvent.click(
          within(dialog).getByRole("button", { name: item }),
        );
      }
      expect(onOpenService).toHaveBeenCalledWith("p", {
        takeOver: [],
        leave: [],
        seen: {},
      });
      expect(onMarkNotConducted).toHaveBeenCalledWith("p");
    });
  });

  it("marks an exercise", () => {
    render(
      <FrameOperationsOverview
        frameOperations={[
          op({ id: "u", name: "Übung Hochwasser", exercise: true }),
          op({ id: "f", name: "Marathon" }),
        ]}
        createAction={noop}
      />,
    );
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

  describe("with Einzeleinsätze", () => {
    it("marks an Einzeleinsatz", () => {
      render(
        <FrameOperationsOverview
          frameOperations={[
            op({ id: "s", name: "Brand", kind: "single" }),
            op({ id: "f", name: "Marathon" }),
          ]}
          createAction={noop}
        />,
      );
      expect(
        within(screen.getByRole("link", { name: /Brand/ })).getByText(
          "Einzeleinsatz",
        ),
      ).toBeInTheDocument();
      expect(
        within(screen.getByRole("link", { name: /Marathon/ })).queryByText(
          "Einzeleinsatz",
        ),
      ).toBeNull();
    });

    it("lets Admin and Führung create an Einsatz", async () => {
      render(
        <FrameOperationsOverview
          frameOperations={[]}
          createAction={noop}
          createSingleAction={vi.fn(async () => ({}))}
          locateSite={vi.fn(async () => ({ error: "x" }))}
          canLead
        />,
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Einsatz anlegen" }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Einsatz anlegen",
      });
      expect(within(dialog).getByLabelText(/Bezeichnung/)).toBeVisible();
    });
  });
});
