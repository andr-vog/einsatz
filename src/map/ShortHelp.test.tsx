import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@/test/render";
import { SHORT_HELP, ShortHelp } from "./ShortHelp";

const open = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Kurzhilfe" }));
  return within(await screen.findByRole("dialog", { name: "Kurzhilfe" }));
};

describe("ShortHelp", () => {
  it("opens with the help for the current view unfolded", async () => {
    render(<ShortHelp topics={["map", "etb", "strength"]} current="etb" />);
    const dialog = await open();

    expect(
      dialog
        .getAllByRole("button")
        .filter((b) => b.hasAttribute("aria-expanded"))
        .map((b) => b.textContent),
    ).toEqual(["ETB", "Lagekarte", "Stärke"]);
    expect(dialog.getByText(SHORT_HELP.etb.points[0])).toBeVisible();
    expect(dialog.getByRole("button", { name: "ETB" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(dialog.getByRole("button", { name: "Lagekarte" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("unfolds another view on request", async () => {
    render(<ShortHelp topics={["map", "etb"]} current="etb" />);
    const dialog = await open();

    await userEvent.click(dialog.getByRole("button", { name: "Lagekarte" }));

    expect(dialog.getByRole("button", { name: "Lagekarte" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("has a title and at least one point for every topic", () => {
    for (const help of Object.values(SHORT_HELP)) {
      expect(help.title).not.toBe("");
      expect(help.points.length).toBeGreaterThan(0);
    }
  });
});
