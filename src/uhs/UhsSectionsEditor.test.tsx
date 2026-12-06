import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { UhsSectionsEditor } from "./UhsSectionsEditor";

function setup() {
  const props = {
    sections: [
      { id: "s1", name: "Sichtung", places: null, color: null },
      { id: "s2", name: "Liegend", places: 4, color: "red" as const },
    ],
    onCreate: vi.fn(async () => ({})),
    onUpdate: vi.fn(async () => ({})),
    onMove: vi.fn(async () => ({})),
    onRetire: vi.fn(async () => ({})),
  };
  render(<UhsSectionsEditor {...props} />);
  return props;
}

describe("UhsSectionsEditor", () => {
  it("saves a changed section", async () => {
    const props = setup();
    const name = screen.getByRole("textbox", { name: "Name von „Sichtung“" });
    await userEvent.clear(name);
    await userEvent.type(name, "Aufnahme");
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(props.onUpdate).toHaveBeenCalledWith("s1", {
      name: "Aufnahme",
      places: null,
      color: null,
    });
  });

  it("creates a new section", async () => {
    const props = setup();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Name des neuen Bereichs" }),
      "Ruhe",
    );
    await userEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    expect(props.onCreate).toHaveBeenCalledWith({
      name: "Ruhe",
      places: null,
      color: null,
    });
  });

  it("moves a section and retires it only after confirming", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("button", { name: "Liegend nach oben" }),
    );
    expect(props.onMove).toHaveBeenCalledWith("s2", "up");
    const [retire] = screen.getAllByRole("button", { name: "Stilllegen" });
    await userEvent.click(retire);
    expect(props.onRetire).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Wirklich stilllegen?" }),
    );
    expect(props.onRetire).toHaveBeenCalledWith("s1");
  });
});
