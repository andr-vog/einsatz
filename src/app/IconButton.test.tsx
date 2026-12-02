import { Menu } from "@mantine/core";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { IconButton } from "./IconButton";

describe("IconButton", () => {
  it("is named by its label and shows it as a tooltip on hover", async () => {
    const onClick = vi.fn();
    render(
      <IconButton label="Karte sperren" onClick={onClick}>
        x
      </IconButton>,
    );
    const button = screen.getByRole("button", { name: "Karte sperren" });

    await userEvent.hover(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Karte sperren",
    );

    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("shows a longer hint in the tooltip, keeping the short name", async () => {
    render(
      <IconButton
        label="Karte sperren"
        hint="Sperren: Die Karte springt nicht mehr von sich aus."
      >
        x
      </IconButton>,
    );
    const button = screen.getByRole("button", { name: "Karte sperren" });

    await userEvent.hover(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Sperren: Die Karte springt nicht mehr von sich aus.",
    );
  });

  it("opens a menu as its target", async () => {
    render(
      <Menu>
        <Menu.Target>
          <IconButton label="Aktionen">⋮</IconButton>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item>Bearbeiten</Menu.Item>
        </Menu.Dropdown>
      </Menu>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Aktionen" }));

    expect(
      await screen.findByRole("menuitem", { name: "Bearbeiten" }),
    ).toBeVisible();
  });
});
