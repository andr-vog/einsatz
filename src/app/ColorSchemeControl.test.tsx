import { Menu } from "@mantine/core";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { render, screen } from "@/test/render";
import { ColorSchemeControl, ColorSchemeMenuItems } from "./ColorSchemeControl";

const STORAGE_KEY = "mantine-color-scheme-value";

describe("ColorSchemeControl", () => {
  it("bietet Automatisch, Hell und Dunkel an und merkt die Wahl am Gerät", async () => {
    const user = userEvent.setup();
    render(<ColorSchemeControl />);

    await user.click(screen.getByRole("button", { name: "Darstellung" }));
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Automatisch", "Hell", "Dunkel"]);

    await user.click(screen.getByRole("menuitem", { name: "Dunkel" }));

    expect(localStorage.getItem(STORAGE_KEY)).toBe("dark");
    expect(document.documentElement).toHaveAttribute(
      "data-mantine-color-scheme",
      "dark",
    );
  });

  it("zeigt die aktuelle Wahl als gewählt", async () => {
    const user = userEvent.setup();
    localStorage.setItem(STORAGE_KEY, "light");
    render(<ColorSchemeControl />);

    await user.click(screen.getByRole("button", { name: "Darstellung" }));

    expect(screen.getByRole("menuitem", { name: "Hell" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(
      screen.getByRole("menuitem", { name: "Dunkel" }),
    ).not.toHaveAttribute("aria-current");
  });
});

describe("ColorSchemeMenuItems", () => {
  it("lässt sich in ein bestehendes Menü einhängen", async () => {
    const user = userEvent.setup();
    render(
      <Menu>
        <Menu.Target>
          <button type="button">Menü</button>
        </Menu.Target>
        <Menu.Dropdown>
          <ColorSchemeMenuItems />
        </Menu.Dropdown>
      </Menu>,
    );

    await user.click(screen.getByRole("button", { name: "Menü" }));
    await user.click(screen.getByRole("menuitem", { name: "Hell" }));

    expect(localStorage.getItem(STORAGE_KEY)).toBe("light");
  });
});
