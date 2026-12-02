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
  const { rerender } = render(<SectionsModal {...props} />);
  return {
    ...props,
    rerender: (over: Partial<typeof props>) =>
      rerender(<SectionsModal {...props} {...over} />),
  };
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

  it("sends nothing on Enter in the empty field", async () => {
    const props = renderModal();

    await userEvent.type(screen.getByLabelText("Neuer Abschnitt"), "  {Enter}");

    expect(props.onCreate).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("starts afresh when opened again", async () => {
    const props = renderModal({
      onCreate: vi.fn(async () => ({
        error: "Einen Abschnitt mit diesem Namen gibt es schon.",
      })),
    });
    await userEvent.type(screen.getByLabelText("Neuer Abschnitt"), "nord");
    await userEvent.type(
      screen.getByLabelText("Name von Abschnitt Süd"),
      "west",
    );
    await userEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    await screen.findByText("Einen Abschnitt mit diesem Namen gibt es schon.");

    props.rerender({ opened: false });
    props.rerender({ opened: true });

    expect(await screen.findByLabelText("Neuer Abschnitt")).toHaveValue("");
    expect(screen.getByLabelText("Name von Abschnitt Süd")).toHaveValue("Süd");
    expect(
      screen.queryByText("Einen Abschnitt mit diesem Namen gibt es schon."),
    ).toBeNull();
  });

  it("keeps a rename being typed when a live update renames the Abschnitt, and follows it otherwise", async () => {
    const props = renderModal();
    await userEvent.clear(screen.getByLabelText("Name von Abschnitt Nord"));
    await userEvent.type(
      screen.getByLabelText("Name von Abschnitt Nord"),
      "Nord (km 0–10)",
    );

    props.rerender({
      sections: [
        { id: "a1", name: "Nordabschnitt" },
        { id: "a2", name: "Südost" },
      ],
    });

    expect(
      screen.getByLabelText("Name von Abschnitt Nordabschnitt"),
    ).toHaveValue("Nord (km 0–10)");
    expect(screen.getByLabelText("Name von Abschnitt Südost")).toHaveValue(
      "Südost",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Nordabschnitt speichern" }),
    );
    expect(props.onRename).toHaveBeenCalledWith("a1", "Nord (km 0–10)");
  });

  it("follows the saved name after a rename", async () => {
    const props = renderModal();
    await userEvent.type(
      screen.getByLabelText("Name von Abschnitt Nord"),
      "ost",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Nord speichern" }),
    );

    props.rerender({
      sections: [
        { id: "a1", name: "Nordost" },
        { id: "a2", name: "Süd" },
      ],
    });
    props.rerender({
      sections: [
        { id: "a1", name: "Nordost (alt)" },
        { id: "a2", name: "Süd" },
      ],
    });

    expect(
      screen.getByLabelText("Name von Abschnitt Nordost (alt)"),
    ).toHaveValue("Nordost (alt)");
  });

  it("says when there is no Abschnitt yet", () => {
    renderModal({ sections: [] });
    expect(
      screen.getByText(
        "Noch kein Abschnitt. Abschnitte gliedern die Einsätze, etwa nach Ort oder Strecke; unten einen anlegen.",
      ),
    ).toBeInTheDocument();
  });
});
