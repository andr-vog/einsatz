import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppMantineProvider } from "./AppMantineProvider";

describe("AppMantineProvider", () => {
  it("zeigt den Inhalt und setzt die Textfarben des hellen Schemas", () => {
    render(
      <AppMantineProvider>
        <p>Inhalt</p>
      </AppMantineProvider>,
    );

    expect(screen.getByText("Inhalt")).toBeInTheDocument();
    const css = [...document.querySelectorAll("style")]
      .map((style) => style.textContent)
      .join("\n");
    expect(css).toContain(
      "--mantine-color-red-text: var(--mantine-color-red-8)",
    );
  });
});
