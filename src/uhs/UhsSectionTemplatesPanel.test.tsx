import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { UhsSectionTemplatesPanel } from "./UhsSectionTemplatesPanel";

describe("UhsSectionTemplatesPanel", () => {
  it("adds, reorders and removes rows and saves the list", async () => {
    const onSave = vi.fn(async () => ({}));
    render(
      <UhsSectionTemplatesPanel
        sections={[
          { name: "Sichtung", places: null, color: "gray" },
          { name: "Liegend", places: 4, color: "red" },
        ]}
        onSave={onSave}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Bereich hinzufügen" }),
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: "Name von Zeile 3" }),
      "Ruhe",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Zeile 2 nach oben" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Zeile 2 entfernen" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Vorlage speichern" }),
    );
    expect(onSave).toHaveBeenCalledWith([
      { name: "Liegend", places: 4, color: "red" },
      { name: "Ruhe", places: null, color: null },
    ]);
    expect(await screen.findByText("Gespeichert.")).toBeInTheDocument();
  });
});
