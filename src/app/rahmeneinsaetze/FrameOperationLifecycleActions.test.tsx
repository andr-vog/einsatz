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
    onReopen: vi.fn(async () => ({})),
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

  it("closes an active Rahmeneinsatz only after confirming that its links get deleted", async () => {
    const props = setup({ status: "active" });

    const dialog = await askToClose();

    expect(dialog).toHaveTextContent(
      "Dabei werden alle Ansichtslinks dieses Rahmeneinsatzes gelöscht.",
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

  it("reopens a closed Rahmeneinsatz from the menu", async () => {
    const props = setup({ status: "closed" });
    await openMenu();
    expect(screen.queryByRole("menuitem", { name: /Abschließen/ })).toBeNull();
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /Wieder öffnen/ }),
    );
    expect(props.onReopen).toHaveBeenCalled();
  });

  it.each(["active", "closed"] as const)(
    "offers no deletion for an Rahmeneinsatz that is %s",
    async (status) => {
      setup({ status });
      await openMenu();
      await screen.findByRole("menuitem", {
        name: status === "active" ? /Abschließen/ : /Wieder öffnen/,
      });
      expect(screen.queryByRole("menuitem", { name: /löschen/i })).toBeNull();
    },
  );
});
