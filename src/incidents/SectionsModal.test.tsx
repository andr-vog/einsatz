import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@/test/render";
import { SectionsModal } from "./SectionsModal";

const SECTIONS = [
  { id: "a1", name: "Nord" },
  { id: "a2", name: "Süd" },
];

function renderModal(over: Partial<Parameters<typeof SectionsModal>[0]> = {}) {
  const props = {
    opened: true,
    onClose: vi.fn(),
    sections: SECTIONS,
    onCreate: vi.fn(async () => ({})),
    onRename: vi.fn(async () => ({})),
    ...over,
  };
  render(<SectionsModal {...props} />);
  return props;
}

describe("SectionsModal", () => {
  it("creates an Abschnitt and empties the field", async () => {
    const props = renderModal();

    expect(screen.getByRole("button", { name: "Anlegen" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Neuer Abschnitt"), "West");
    await userEvent.click(screen.getByRole("button", { name: "Anlegen" }));

    expect(props.onCreate).toHaveBeenCalledWith("West");
    expect(screen.getByLabelText("Neuer Abschnitt")).toHaveValue("");
  });

  it("sends nothing more while an Abschnitt is being created, and keeps a name typed meanwhile", async () => {
    let finish: (result: object) => void = () => {};
    const props = renderModal({
      onCreate: vi.fn(
        () =>
          new Promise<object>((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const field = () => screen.getByLabelText("Neuer Abschnitt");

    await userEvent.type(field(), "West{Enter}");
    await userEvent.clear(field());
    await userEvent.type(field(), "Ost{Enter}");
    expect(props.onCreate).toHaveBeenCalledTimes(1);

    await act(async () => finish({}));
    expect(field()).toHaveValue("Ost");
  });

  it("renames an Abschnitt only when its name changed", async () => {
    const props = renderModal();
    const save = () => screen.getByRole("button", { name: "Nord speichern" });

    expect(save()).toBeDisabled();
    await userEvent.clear(screen.getByLabelText("Name von Abschnitt Nord"));
    await userEvent.type(
      screen.getByLabelText("Name von Abschnitt Nord"),
      "Nordost",
    );
    await userEvent.click(save());

    expect(props.onRename).toHaveBeenCalledWith("a1", "Nordost");
  });

  it("shows the error and keeps the input", async () => {
    renderModal({
      onCreate: vi.fn(async () => ({
        error: "Einen Abschnitt mit diesem Namen gibt es schon.",
      })),
    });

    await userEvent.type(screen.getByLabelText("Neuer Abschnitt"), "nord");
    await userEvent.click(screen.getByRole("button", { name: "Anlegen" }));

    expect(
      await screen.findByText(
        "Einen Abschnitt mit diesem Namen gibt es schon.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Neuer Abschnitt")).toHaveValue("nord");
  });

  it("says when there is no Abschnitt yet", () => {
    renderModal({ sections: [] });
    expect(screen.getByText("Noch kein Abschnitt.")).toBeInTheDocument();
  });
});
