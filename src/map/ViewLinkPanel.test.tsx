import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/app/action-result";
import { buttonColor } from "@/test/button-color";
import { clickModalOverlay } from "@/test/modal-overlay";
import {
  act,
  fireEvent,
  notificationArea,
  render,
  screen,
  waitFor,
  within,
} from "@/test/render";
import { ViewLinkPanel, type ViewLinkPanelProps } from "./ViewLinkPanel";
import { viewLinkItem } from "./ViewLinkPanel.fixtures";

const leitstelle = viewLinkItem({
  id: "1",
  label: "Leitstelle",
  token: "tok-a",
});

function setup(over: Partial<ViewLinkPanelProps> = {}) {
  const props: ViewLinkPanelProps = {
    links: [],
    onCreate: vi.fn(async () => ({})),
    onRevoke: vi.fn(async () => ({})),
    ...over,
  };
  const { rerender } = render(<ViewLinkPanel {...props} />);
  return { ...props, removePanel: () => rerender(<p>Lagekarte</p>) };
}

const createButton = () =>
  screen.getByRole("button", { name: /Ansichtslink erzeugen/i });

async function createLeitstelle() {
  fireEvent.change(screen.getByLabelText(/Bezeichnung/i), {
    target: { value: "Leitstelle" },
  });
  await userEvent.click(createButton());
}

async function askToRevoke(name = "Leitstelle") {
  await userEvent.click(
    screen.getByRole("button", { name: `${name} widerrufen` }),
  );
  return screen.findByRole("dialog", {
    name: `Ansichtslink „${name}“ widerrufen`,
  });
}

const confirmButton = (dialog: HTMLElement) =>
  within(dialog).getByRole("button", { name: "Widerrufen" });

describe("ViewLinkPanel", () => {
  it("shows an empty-state hint when there are no view links", () => {
    setup({ links: [] });
    expect(screen.getByText(/noch kein ansichtslink/i)).toBeInTheDocument();
  });

  it("creates a named view link and clears the field", async () => {
    const props = setup();
    await createLeitstelle();
    expect(props.onCreate).toHaveBeenCalledWith("Leitstelle", 168);
    expect(screen.getByLabelText(/Bezeichnung/i)).toHaveValue("");
  });

  it("disables the create button while a creation is in flight", async () => {
    let resolve: (result: ActionResult) => void = () => {};
    const onCreate = vi.fn(
      () => new Promise<ActionResult>((r) => (resolve = r)),
    );
    setup({ onCreate });
    await createLeitstelle();
    expect(createButton()).toBeDisabled();
    // Die Erzeugung abschließen und das folgende State-Update (Feld leeren,
    // Ladezustand beenden) abwarten, damit es innerhalb act() flusht.
    resolve({});
    await waitFor(() => expect(createButton()).toBeEnabled());
  });

  describe("when creating fails", () => {
    it("shows the failure as a notification titled Ansichtslinks, not atop the panel", async () => {
      setup({ onCreate: vi.fn(async () => ({ error: "Rahmeneinsatz zu." })) });

      await createLeitstelle();

      const notification = await screen.findByRole("alert");
      expect(notification).toHaveTextContent("Ansichtslinks");
      expect(notification).toHaveTextContent("Rahmeneinsatz zu.");
      expect(notificationArea()).toContainElement(notification);
    });

    it.each([
      [
        "a returned error",
        async () => ({ error: "Bezeichnung zu lang." }),
        "Bezeichnung zu lang.",
      ],
      [
        "a thrown failure",
        async (): Promise<ActionResult> => {
          throw new Error("offline");
        },
        "Das hat nicht geklappt. Bitte erneut versuchen.",
      ],
    ])(
      "shows %s and keeps the label for another try",
      async (_, onCreate, message) => {
        setup({ onCreate });

        await createLeitstelle();

        expect(await screen.findByRole("alert")).toHaveTextContent(message);
        expect(screen.getByLabelText(/Bezeichnung/i)).toHaveValue("Leitstelle");
        expect(createButton()).toBeEnabled();
      },
    );

    it("clears the failure and the field once a retry succeeds", async () => {
      const onCreate = vi
        .fn<ViewLinkPanelProps["onCreate"]>()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce({});
      setup({ onCreate });
      await createLeitstelle();
      await screen.findByRole("alert");

      await userEvent.click(createButton());

      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
      expect(screen.getByLabelText(/Bezeichnung/i)).toHaveValue("");
    });

    describe("the failure", () => {
      async function setupWithFailure() {
        setup({
          links: [leitstelle],
          onCreate: vi.fn(async () => ({ error: "Bezeichnung zu lang." })),
        });
        await createLeitstelle();
        expect(await screen.findByRole("alert")).toHaveTextContent(
          "Bezeichnung zu lang.",
        );
      }

      it("goes away when the revoke confirmation opens", async () => {
        await setupWithFailure();

        await askToRevoke();

        expect(screen.queryByRole("alert")).toBeNull();
      });

      it("stays when the panel goes away", async () => {
        const { removePanel } = setup({
          onCreate: vi.fn(async () => ({ error: "Bezeichnung zu lang." })),
        });
        await createLeitstelle();
        await screen.findByRole("alert");

        removePanel();
        await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

        expect(screen.getByRole("alert")).toHaveTextContent(
          "Bezeichnung zu lang.",
        );
      });

      it("stays while typing a Bezeichnung", async () => {
        await setupWithFailure();

        await userEvent.type(screen.getByLabelText(/Bezeichnung/i), " Nord");

        expect(screen.getByRole("alert")).toHaveTextContent(
          "Bezeichnung zu lang.",
        );
      });
    });
  });

  it("creates a link for the chosen Gültigkeit", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("combobox", { name: "Gültig" }));
    await userEvent.click(
      await screen.findByRole("option", { name: "12 Stunden" }),
    );

    await createLeitstelle();

    expect(props.onCreate).toHaveBeenCalledWith("Leitstelle", 12);
  });

  it("offers copy and QR only for a link just created here, saying to pass it on now", async () => {
    const onCreate = vi.fn(async () => ({ id: "9", token: "tok-neu" }));
    const { rerender } = render(
      <ViewLinkPanel
        links={[viewLinkItem()]}
        onCreate={onCreate}
        onRevoke={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /kopieren/ })).toBeNull();

    await createLeitstelle();
    rerender(
      <ViewLinkPanel
        links={[viewLinkItem(), viewLinkItem({ id: "9", label: "Presse" })]}
        onCreate={onCreate}
        onRevoke={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Presse kopieren" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Leitstelle kopieren" }),
    ).toBeNull();
    expect(
      screen.getByText(/Später lässt sich dieser Link nicht mehr anzeigen/),
    ).toBeInTheDocument();
  });

  it("tells until when a link is valid and who made it, and when and by whom it was revoked", () => {
    setup({
      links: [
        viewLinkItem({ expiresAt: "2099-12-04T10:00:00Z" }),
        viewLinkItem({
          id: "2",
          label: "Presse",
          revokedAt: "2026-12-03T18:00:00Z",
          revokedBy: "bernd",
        }),
        viewLinkItem({
          id: "3",
          label: "Stab",
          expiresAt: "2026-12-01T10:00:00Z",
        }),
      ],
    });

    expect(screen.getByText("gültig bis 04.12.99, 11:00 · anna")).toBeVisible();
    expect(
      screen.getByText("widerrufen 03.12.26, 19:00 · bernd"),
    ).toBeVisible();
    expect(screen.getByText("abgelaufen 01.12.26, 11:00 · anna")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Leitstelle widerrufen" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Presse widerrufen" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Stab widerrufen" }),
    ).toBeNull();
  });

  it("lists links with their label and shows a fallback for a blank one", () => {
    setup({
      links: [
        viewLinkItem({ id: "1", label: "Leitstelle", token: "tok-a" }),
        viewLinkItem({ id: "2", label: "", token: "tok-b" }),
      ],
    });
    expect(screen.getByText("Leitstelle")).toBeInTheDocument();
    expect(screen.getByText("Ansichtslink")).toBeInTheDocument();
  });

  describe("copying a link", () => {
    const writeText = vi.fn();
    const provideClipboard = () =>
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText },
      });
    const copy = () =>
      userEvent.click(
        screen.getByRole("button", { name: /Leitstelle kopieren/i }),
      );

    const removeClipboard = () => {
      writeText.mockReset();
      delete (navigator as { clipboard?: unknown }).clipboard;
    };
    beforeEach(removeClipboard);
    afterEach(removeClipboard);

    it("copies the view URL of a link and confirms it with 'kopiert', like the device link panel", async () => {
      writeText.mockResolvedValue(undefined);
      provideClipboard();
      setup({ links: [leitstelle] });

      await copy();

      expect(writeText).toHaveBeenCalledWith(
        expect.stringContaining("/view/tok-a"),
      );
      expect(await screen.findByText("kopiert")).toBeInTheDocument();
    });

    it("does not confirm 'kopiert' and hints instead in the panel when the clipboard API is unavailable", async () => {
      // Unsicherer Kontext / In-App-Webview: navigator.clipboard fehlt ganz.
      setup({ links: [leitstelle] });

      await copy();

      expect(screen.queryByText("kopiert")).toBeNull();
      const hint = await screen.findByRole("alert");
      expect(hint).toHaveTextContent(/Kopieren nicht möglich/);
      expect(notificationArea()).not.toContainElement(hint);
    });

    it("does not confirm 'kopiert' when writing to the clipboard is rejected", async () => {
      writeText.mockRejectedValue(new Error("denied"));
      provideClipboard();
      setup({ links: [leitstelle] });

      await copy();

      expect(writeText).toHaveBeenCalled();
      expect(screen.queryByText("kopiert")).toBeNull();
      expect(await screen.findByRole("alert")).toHaveTextContent(
        /nicht möglich/i,
      );
    });

    it("keeps the failure fallback visible instead of auto-hiding it", async () => {
      // Der Fehlerhinweis zeigt die einzige Stelle mit der rohen URL zum manuellen
      // Kopieren – anders als „kopiert" darf er nicht nach 2s verschwinden.
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        setup({ links: [leitstelle] });
        await copy();
        expect(await screen.findByRole("alert")).toBeInTheDocument();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(2500);
        });
        expect(screen.getByRole("alert")).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("reveals a QR code on demand", async () => {
    setup({ links: [leitstelle] });
    expect(
      screen.queryByRole("img", { name: "QR-Code Leitstelle" }),
    ).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: /Leitstelle QR/i }),
    );
    expect(
      screen.getByRole("img", { name: "QR-Code Leitstelle" }),
    ).toBeInTheDocument();
  });

  describe("revoking a link", () => {
    it("asks in a dialog, not inline in the row, and revokes only once confirmed", async () => {
      const onRevoke = vi.fn(async () => ({}));
      setup({ links: [leitstelle], onRevoke });

      const dialog = await askToRevoke();

      expect(onRevoke).not.toHaveBeenCalled();
      expect(dialog).toHaveTextContent(
        "Wer diesen Link hat, sieht die Lage sofort nicht mehr.",
      );
      expect(buttonColor(confirmButton(dialog))).toBe("red");
      expect(
        screen.queryByText("Zugang für diesen Link sofort beenden?"),
      ).toBeNull();

      await userEvent.click(confirmButton(dialog));

      expect(onRevoke).toHaveBeenCalledWith("1");
      expect(onRevoke).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("names a link without a label „Ansichtslink“ in the title", async () => {
      setup({
        links: [viewLinkItem({ id: "2", label: "  ", token: "tok-b" })],
      });

      expect(await askToRevoke("Ansichtslink")).toBeInTheDocument();
    });

    it.each([
      [
        "with Abbrechen",
        (dialog: HTMLElement) =>
          userEvent.click(
            within(dialog).getByRole("button", { name: "Abbrechen" }),
          ),
      ],
      ["on Escape", () => userEvent.keyboard("{Escape}")],
      ["on a click beside the confirmation", () => clickModalOverlay()],
    ])("does not revoke when cancelled %s", async (_, cancel) => {
      const onRevoke = vi.fn(async () => ({}));
      setup({ links: [leitstelle], onRevoke });
      const dialog = await askToRevoke();

      await cancel(dialog);

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(onRevoke).not.toHaveBeenCalled();
      expect(screen.getByText("Leitstelle")).toBeInTheDocument();
    });

    it.each([
      [
        "a returned error",
        async () => ({ error: "Ansichtslink nicht gefunden." }),
        "Ansichtslink nicht gefunden.",
      ],
      [
        "a thrown failure",
        async (): Promise<ActionResult> => {
          throw new Error("offline");
        },
        "Das hat nicht geklappt. Bitte erneut versuchen.",
      ],
    ])(
      "shows %s in the open confirmation and keeps the link",
      async (_, onRevoke, message) => {
        setup({ links: [leitstelle], onRevoke });
        const dialog = await askToRevoke();

        await userEvent.click(confirmButton(dialog));

        expect(await within(dialog).findByRole("alert")).toHaveTextContent(
          message,
        );
        expect(screen.getByText("Leitstelle")).toBeInTheDocument();
        expect(confirmButton(dialog)).toBeEnabled();
        expect(
          within(dialog).getByRole("button", { name: "Abbrechen" }),
        ).toBeEnabled();
      },
    );

    it("stays locked while revoking", async () => {
      const onRevoke = vi.fn(() => new Promise<ActionResult>(() => {}));
      setup({ links: [leitstelle], onRevoke });
      const dialog = await askToRevoke();

      await userEvent.click(confirmButton(dialog));
      await userEvent.keyboard("{Escape}");
      await clickModalOverlay();
      await userEvent.click(confirmButton(dialog), { pointerEventsCheck: 0 });

      expect(
        within(dialog).getByRole("button", { name: "Abbrechen" }),
      ).toBeDisabled();
      expect(screen.getByRole("dialog")).toBe(dialog);
      expect(onRevoke).toHaveBeenCalledTimes(1);
    });

    describe("while a creation that fails runs behind it", () => {
      async function failCreationBehindConfirmation() {
        let fail: (result: ActionResult) => void = () => {};
        setup({
          links: [leitstelle],
          onCreate: vi.fn(
            () => new Promise<ActionResult>((resolve) => (fail = resolve)),
          ),
        });
        await createLeitstelle();
        const dialog = await askToRevoke();
        await act(async () => fail({ error: "Rahmeneinsatz zu." }));
        return dialog;
      }

      it("shows the failure outside the dialog, closable with the dialog open", async () => {
        const dialog = await failCreationBehindConfirmation();

        const notification = await screen.findByRole("alert");
        expect(notification).toHaveTextContent("Rahmeneinsatz zu.");
        expect(notificationArea()).toContainElement(notification);
        await userEvent.click(
          within(notification).getByRole("button", {
            name: "Meldung schließen",
          }),
        );

        await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
        expect(screen.getByRole("dialog")).toBe(dialog);
      });

      it("closes the notification once the revocation is confirmed", async () => {
        const dialog = await failCreationBehindConfirmation();

        await userEvent.click(confirmButton(dialog));

        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
      });
    });
  });
});
