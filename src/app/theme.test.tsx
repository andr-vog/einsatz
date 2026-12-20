import { Badge, DEFAULT_THEME, Modal, mergeMantineTheme } from "@mantine/core";
import { describe, expect, it } from "vitest";
import { render, screen } from "@/test/render";
import { cssVariablesResolver, theme } from "./theme";

function renderModal() {
  render(
    <Modal opened onClose={() => {}} title="Kartenzeichen bearbeiten">
      Inhalt
    </Modal>,
  );
  const dialog = screen.getByRole("dialog");
  const title = document.getElementById(
    dialog.getAttribute("aria-labelledby") ?? "",
  ) as HTMLElement;
  return { title, header: title.parentElement as HTMLElement };
}

describe("theme", () => {
  it("sets every dialog title semi-bold with line spacing", () => {
    const { title } = renderModal();

    expect(title).toHaveStyle({ fontWeight: "600", lineHeight: "1.35" });
  });

  it("lets a long dialog title wrap inside the dialog", () => {
    const { title } = renderModal();

    expect(title).toHaveStyle({ minWidth: "0", overflowWrap: "anywhere" });
  });

  it("keeps the close button level with the first title line", () => {
    const { header } = renderModal();

    expect(header).toHaveStyle({ alignItems: "flex-start" });
  });
});

describe("theme for Badges", () => {
  it("writes Badges in normal case, not in capitals", () => {
    render(<Badge>Aktiv</Badge>);

    const badge = screen
      .getByText("Aktiv")
      .closest(".mantine-Badge-root") as HTMLElement;
    expect(badge.style.textTransform).toBe("none");
  });
});

describe("cssVariablesResolver", () => {
  it.each(["red", "orange", "green", "blue"])(
    "setzt %s als Text im hellen Schema dunkel genug",
    (color) => {
      const { light } = cssVariablesResolver(
        mergeMantineTheme(DEFAULT_THEME, theme),
      );
      expect(light[`--mantine-color-${color}-text`]).toBe(
        `var(--mantine-color-${color}-8)`,
      );
    },
  );
});

describe("Kontrast nach WCAG AA (axe in e2e/barrierefreiheit.spec.ts)", () => {
  const variables = () =>
    cssVariablesResolver(mergeMantineTheme(DEFAULT_THEME, theme));

  it("setzt gedimmten Text im hellen Schema dunkler als Mantines Grau 6", () => {
    expect(variables().light["--mantine-color-dimmed"]).toBe("#5c636a");
  });

  it("setzt gedimmten Text im dunklen Schema heller als Mantines Dunkel 2", () => {
    expect(variables().dark["--mantine-color-dimmed"]).toBe("#a8a8a8");
  });

  it("setzt Links im dunklen Schema in hellem DRK-Rot", () => {
    expect(variables().dark["--mantine-color-anchor"]).toBe(
      "var(--mantine-color-drk-2)",
    );
  });

  it("schreibt auf hellen Flächen wie grünen Badges dunkel statt weiß", () => {
    expect(theme.autoContrast).toBe(true);
  });
});
