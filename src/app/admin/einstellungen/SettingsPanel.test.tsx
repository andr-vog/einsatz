import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { SettingsPanel } from "./SettingsPanel";

describe("SettingsPanel", () => {
  it("switches „2FA für alle“", async () => {
    const onSet = vi.fn(async () => ({}));
    render(
      <SettingsPanel twoFactorForAll={false} onSetTwoFactorForAll={onSet} />,
    );
    const toggle = screen.getByRole("switch", {
      name: "Zwei-Faktor-Anmeldung für alle Rollen",
    });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(onSet).toHaveBeenCalledWith(true);
    expect(toggle).toBeChecked();
  });

  it("keeps the old state and shows why when saving fails", async () => {
    render(
      <SettingsPanel
        twoFactorForAll
        onSetTwoFactorForAll={async () => ({
          error: "Das hat nicht geklappt.",
        })}
      />,
    );
    const toggle = screen.getByRole("switch");
    await userEvent.click(toggle);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Das hat nicht geklappt.",
    );
    expect(toggle).toBeChecked();
  });
});
