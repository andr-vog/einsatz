import { afterEach, describe, expect, it } from "vitest";
import { render } from "@/test/render";
import { PrintColorScheme } from "./PrintColorScheme";

const root = () => document.documentElement;

afterEach(() => {
  root().removeAttribute("data-mantine-color-scheme");
});

describe("PrintColorScheme", () => {
  it("druckt hell und schaltet danach zurück auf dunkel", () => {
    render(<PrintColorScheme />);
    root().setAttribute("data-mantine-color-scheme", "dark");

    window.dispatchEvent(new Event("beforeprint"));
    expect(root()).toHaveAttribute("data-mantine-color-scheme", "light");

    window.dispatchEvent(new Event("afterprint"));
    expect(root()).toHaveAttribute("data-mantine-color-scheme", "dark");
  });

  it("hört nach dem Aushängen nicht mehr auf den Druck", () => {
    const { unmount } = render(<PrintColorScheme />);
    unmount();
    root().setAttribute("data-mantine-color-scheme", "dark");

    window.dispatchEvent(new Event("beforeprint"));

    expect(root()).toHaveAttribute("data-mantine-color-scheme", "dark");
  });
});
