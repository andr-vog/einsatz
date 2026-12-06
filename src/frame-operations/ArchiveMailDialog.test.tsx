import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@/test/render";
import { ArchiveMailDialog } from "./ArchiveMailDialog";

function setup(
  onSend = vi.fn(async (_mail: unknown) => ({}) as { error?: string }),
) {
  const onClose = vi.fn();
  render(
    <ArchiveMailDialog
      opened
      onClose={onClose}
      number="2026-014"
      name="Stadtlauf"
      preset={{
        recipients: ["leitung@example.org"],
        suggestions: ["leitung@example.org", "kv@example.org"],
      }}
      onSend={onSend}
    />,
  );
  return { onSend, onClose };
}

describe("ArchiveMailDialog", () => {
  it("presets recipients, subject and text, and says that no Patientenprotokoll goes along", async () => {
    setup();
    const dialog = await screen.findByRole("dialog", {
      name: "Archiv per E-Mail senden",
    });
    expect(within(dialog).getByText("leitung@example.org")).toBeVisible();
    expect(within(dialog).getByLabelText("Betreff")).toHaveValue(
      "Einsatzarchiv 2026-014 Stadtlauf",
    );
    expect(
      (within(dialog).getByLabelText("Text") as HTMLTextAreaElement).value,
    ).toContain("„Stadtlauf“ (2026-014)");
    expect(dialog).toHaveTextContent(
      "Patientenprotokolle gehen nicht per E-Mail.",
    );
  });

  it("sends to the recipients typed in, separated by commas", async () => {
    const { onSend, onClose } = setup();
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(
      within(dialog).getByRole("combobox", { name: /Empfänger/ }),
      "kv@example.org,",
    );
    const subject = within(dialog).getByLabelText("Betreff");
    await userEvent.clear(subject);
    await userEvent.type(subject, "Archiv Stadtlauf");

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Senden" }),
    );

    expect(onSend).toHaveBeenCalledWith({
      recipients: ["leitung@example.org", "kv@example.org"],
      subject: "Archiv Stadtlauf",
      text: expect.stringContaining("Guten Tag"),
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("shows a refused mailing in the dialog and stays open", async () => {
    const { onClose } = setup(
      vi.fn(async () => ({ error: "Der Versand ist fehlgeschlagen: 535" })),
    );
    const dialog = await screen.findByRole("dialog");

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Senden" }),
    );

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Der Versand ist fehlgeschlagen: 535",
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("can be skipped", async () => {
    const { onSend, onClose } = setup();
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abbrechen" }),
    );
    expect(onClose).toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
  });
});
