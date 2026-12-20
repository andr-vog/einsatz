import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@/test/render";
import {
  FrameOperationLifecycleActions,
  type FrameOperationLifecycleActionsProps,
} from "./FrameOperationLifecycleActions";

function setup(over: Partial<FrameOperationLifecycleActionsProps> = {}) {
  const props: FrameOperationLifecycleActionsProps = {
    name: "Hochwasser",
    status: "active",
    onClose: vi.fn(async () => ({})),
    onCreateArchive: vi.fn(async () => ({})),
    onOpenService: vi.fn(async () => ({})),
    onMarkNotConducted: vi.fn(async () => ({})),
    ...over,
  };
  render(<FrameOperationLifecycleActions {...props} />);
  return props;
}

const openMenu = () =>
  userEvent.click(
    screen.getByRole("button", { name: /Rahmeneinsatz-Aktionen/ }),
  );

describe("FrameOperationLifecycleActions", () => {
  async function askToClose() {
    await openMenu();
    expect(
      screen.queryByRole("menuitem", { name: /Wieder öffnen/ }),
    ).toBeNull();
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /Abschließen/ }),
    );
    return screen.findByRole("dialog", {
      name: "Rahmeneinsatz „Hochwasser“ abschließen",
    });
  }

  it("closes an active Rahmeneinsatz only after confirming that it is final and its links get deleted", async () => {
    const props = setup({ status: "active" });

    const dialog = await askToClose();

    expect(dialog).toHaveTextContent("Der Abschluss ist endgültig");
    expect(dialog).toHaveTextContent("als PDF/A archiviert");
    expect(dialog).toHaveTextContent(
      "Alle Ansichtslinks dieses Rahmeneinsatzes werden gelöscht.",
    );
    expect(props.onClose).not.toHaveBeenCalled();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abschließen" }),
    );
    expect(props.onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("lists the open Einsätze that get closed with it", async () => {
    setup({ openIncidents: ["E 1 Verletzter Läufer", "E 3 Kreislauf"] });
    const dialog = await askToClose();

    expect(dialog).toHaveTextContent(
      "Diese offenen Einsätze werden mit abgeschlossen, ihre Fahrzeuge kehren in den Pool zurück:",
    );
    expect(
      within(dialog)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["E 1 Verletzter Läufer", "E 3 Kreislauf"]);
  });

  it("reminds to let devices that were offline catch up, naming who lost the connection lately", async () => {
    setup({
      lostConnections: [
        { name: "anna", lostAt: "2026-12-19T13:05:00.000Z" },
        { name: "Lea Lang (MUR)", lostAt: "2026-12-19T13:20:00.000Z" },
      ],
    });
    const dialog = await askToClose();

    expect(dialog).toHaveTextContent(
      "Arbeitsplätze, die offline waren, vorher abgleichen lassen",
    );
    expect(dialog).toHaveTextContent(
      "Live-Verbindung in den letzten 30 Minuten verloren und nicht zurück: anna (14:05), Lea Lang (MUR) (14:20)",
    );
  });

  it("names nobody when no connection was lost", async () => {
    setup();
    const dialog = await askToClose();
    expect(dialog).not.toHaveTextContent("Live-Verbindung");
  });

  it("names no Einsätze when none is open", async () => {
    setup();
    const dialog = await askToClose();
    expect(dialog).not.toHaveTextContent("offenen Einsätze");
  });

  it("does not close the Rahmeneinsatz when the confirmation is cancelled", async () => {
    const props = setup({ status: "active" });

    const dialog = await askToClose();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abbrechen" }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("shows a refused Abschließen in the dialog and keeps it open", async () => {
    setup({ onClose: async () => ({ error: "Ungültige ID." }) });

    const dialog = await askToClose();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abschließen" }),
    );

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Ungültige ID.",
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("offers only „Archiv erzeugen“ for a closed Rahmeneinsatz without archive", async () => {
    const props = setup({ status: "closed" });
    await openMenu();
    const item = await screen.findByRole("menuitem", {
      name: "Archiv erzeugen",
    });
    expect(screen.getAllByRole("menuitem")).toEqual([item]);
    await userEvent.click(item);
    expect(props.onCreateArchive).toHaveBeenCalled();
  });

  it("asks to mail the archive right after a successful Abschluss, if mailing is set up", async () => {
    const onMailArchive = vi.fn();
    setup({ status: "active", onMailArchive });

    const dialog = await askToClose();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abschließen" }),
    );

    await waitFor(() => expect(onMailArchive).toHaveBeenCalledTimes(1));
  });

  it("does not ask to mail when the Abschluss was refused", async () => {
    const onMailArchive = vi.fn();
    setup({
      onClose: async () => ({ error: "Ungültige ID." }),
      onMailArchive,
    });

    const dialog = await askToClose();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abschließen" }),
    );

    await within(dialog).findByRole("alert");
    expect(onMailArchive).not.toHaveBeenCalled();
  });

  it("offers only „Archiv per E-Mail senden“ for a closed Rahmeneinsatz with its archive, if mailing is set up", async () => {
    const onMailArchive = vi.fn();
    setup({ status: "closed", hasArchive: true, onMailArchive });
    await openMenu();
    const item = await screen.findByRole("menuitem", {
      name: "Archiv per E-Mail senden",
    });
    expect(screen.getAllByRole("menuitem")).toEqual([item]);
    await userEvent.click(item);
    expect(onMailArchive).toHaveBeenCalled();
  });

  it("offers „Archiv erzeugen“ again once an entry arrived after the archive", async () => {
    const props = setup({
      status: "closed",
      hasArchive: true,
      archiveOutdated: true,
    });
    await openMenu();
    const item = await screen.findByRole("menuitem", {
      name: "Archiv erzeugen",
    });
    expect(screen.getAllByRole("menuitem")).toEqual([item]);
    await userEvent.click(item);
    expect(props.onCreateArchive).toHaveBeenCalled();
  });

  it("says why „Archiv erzeugen“ failed", async () => {
    setup({
      status: "closed",
      onCreateArchive: vi.fn(async () => ({
        error: "Das Archiv-PDF ließ sich nicht erzeugen.",
      })),
    });
    await openMenu();
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Archiv erzeugen" }),
    );
    expect(
      await screen.findByText("Das Archiv-PDF ließ sich nicht erzeugen."),
    ).toBeInTheDocument();
  });

  it("has nothing to offer for a closed Rahmeneinsatz with its archive: closing is final", () => {
    setup({ status: "closed", hasArchive: true });
    expect(
      screen.queryByRole("button", { name: /Rahmeneinsatz-Aktionen/ }),
    ).toBeNull();
  });

  it.each(["active", "closed"] as const)(
    "offers no deletion for an Rahmeneinsatz that is %s",
    async (status) => {
      setup({ status });
      await openMenu();
      await screen.findByRole("menuitem", {
        name: status === "active" ? /Abschließen/ : /Archiv erzeugen/,
      });
      expect(screen.queryByRole("menuitem", { name: /löschen/i })).toBeNull();
    },
  );

  describe("in Vorbereitung", () => {
    it("opens the Dienst only after confirming", async () => {
      const props = setup({ status: "planned" });
      await openMenu();
      expect(
        screen.queryByRole("menuitem", { name: /Abschließen/ }),
      ).toBeNull();
      await userEvent.click(
        await screen.findByRole("menuitem", { name: "Dienst eröffnen" }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Dienst „Hochwasser“ eröffnen",
      });
      expect(dialog).toHaveTextContent("Das ETB beginnt jetzt");
      expect(props.onOpenService).not.toHaveBeenCalled();
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Dienst eröffnen" }),
      );
      expect(props.onOpenService).toHaveBeenCalledTimes(1);
      expect(props.onOpenService).toHaveBeenCalledWith({
        takeOver: [],
        leave: [],
        seen: {},
      });
    });

    it("asks for each vehicle and Helfer still in a running Rahmeneinsatz whether to take it over", async () => {
      const props = setup({
        status: "planned",
        startConflicts: [
          {
            id: "v1",
            kind: "fahrzeug",
            name: "RK 83/1",
            elsewhere: "Stadtlauf",
            detail: "Status 4, Einsatz 3",
            crew: ["Lea Lang (MUR)", "Tom Tal (MUR)"],
          },
          {
            id: "u1",
            kind: "helfer",
            name: "Vico Vogelgesang (STM)",
            elsewhere: "Stadtlauf",
            detail: "Führung, Führungsassistenz",
          },
        ],
      });
      await openMenu();
      await userEvent.click(
        await screen.findByRole("menuitem", { name: "Dienst eröffnen" }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Dienst „Hochwasser“ eröffnen",
      });
      expect(dialog).toHaveTextContent(
        "RK 83/1 ist noch in „Stadtlauf“ (Status 4, Einsatz 3).",
      );
      expect(dialog).toHaveTextContent(
        "Bei „übernehmen“ geht die Besatzung mit: Lea Lang (MUR), Tom Tal (MUR)",
      );
      const confirm = within(dialog).getByRole("button", {
        name: "Dienst eröffnen",
      });

      await userEvent.click(
        within(
          within(dialog).getByRole("radiogroup", { name: /RK 83\/1/ }),
        ).getByRole("radio", { name: "In „Hochwasser“ übernehmen" }),
      );
      await userEvent.click(confirm);
      expect(props.onOpenService).not.toHaveBeenCalled();
      expect(dialog).toHaveTextContent(
        "Bitte für jedes Fahrzeug und jeden Helfer entscheiden.",
      );

      await userEvent.click(
        within(
          within(dialog).getByRole("radiogroup", { name: /Vico Vogelgesang/ }),
        ).getByRole("radio", { name: "Nicht einplanen" }),
      );
      await userEvent.click(confirm);
      expect(props.onOpenService).toHaveBeenCalledWith({
        takeOver: ["v1"],
        leave: ["u1"],
        seen: {
          v1: "Stadtlauf\u0000Status 4, Einsatz 3\u0000Lea Lang (MUR)\u0000Tom Tal (MUR)",
          u1: "Stadtlauf\u0000Führung, Führungsassistenz",
        },
      });
    });

    it("marks the Dienst as nicht durchgeführt only after confirming", async () => {
      const props = setup({ status: "planned" });
      await openMenu();
      await userEvent.click(
        await screen.findByRole("menuitem", { name: "Nicht durchgeführt" }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Dienst „Hochwasser“ nicht durchgeführt",
      });
      expect(dialog).toHaveTextContent("lässt sich nicht wieder öffnen");
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Nicht durchgeführt" }),
      );
      expect(props.onMarkNotConducted).toHaveBeenCalledTimes(1);
    });
  });

  it("offers nothing for a Rahmeneinsatz that was nicht durchgeführt", () => {
    setup({ status: "closed", notConducted: true });
    expect(
      screen.queryByRole("button", { name: /Rahmeneinsatz-Aktionen/ }),
    ).toBeNull();
  });
});
