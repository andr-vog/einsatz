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
  userEvent.click(screen.getByRole("button", { name: /Einsatz-Aktionen/ }));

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
      name: "Einsatz „Hochwasser“ abschließen",
    });
  }

  it("closes an active Einsatz only after confirming that its links get deleted", async () => {
    const props = setup({ status: "active" });

    const dialog = await askToClose();

    expect(dialog).toHaveTextContent(
      "Dabei werden alle Ansichtslinks dieses Einsatzes gelöscht.",
    );
    expect(props.onClose).not.toHaveBeenCalled();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abschließen" }),
    );
    expect(props.onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("does not close the Einsatz when the confirmation is cancelled", async () => {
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

  it("reopens a closed Einsatz from the menu", async () => {
    const props = setup({ status: "closed" });
    await openMenu();
    expect(screen.queryByRole("menuitem", { name: /Abschließen/ })).toBeNull();
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /Wieder öffnen/ }),
    );
    expect(props.onReopen).toHaveBeenCalled();
  });

  it.each(["active", "closed"] as const)(
    "offers no deletion for an Einsatz that is %s",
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
