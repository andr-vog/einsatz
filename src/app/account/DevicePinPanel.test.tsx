import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { DevicePinPanel } from "./DevicePinPanel";

describe("DevicePinPanel", () => {
  it("saves a PIN entered twice the same", async () => {
    const onSave = vi.fn(async () => ({}));
    render(<DevicePinPanel set={false} onSave={onSave} />);
    expect(screen.getByText(/Noch keine Tablet-PIN gesetzt/)).toBeVisible();

    await userEvent.type(screen.getByLabelText(/^Tablet-PIN\s*\*?$/), "4711");
    await userEvent.type(screen.getByLabelText(/wiederholen/), "4711");
    await userEvent.click(
      screen.getByRole("button", { name: "Tablet-PIN speichern" }),
    );

    expect(onSave).toHaveBeenCalledWith("4711");
    expect(await screen.findByText("Tablet-PIN gespeichert.")).toBeVisible();
  });

  it("does not save two different PINs, and shows a refused one", async () => {
    const onSave = vi.fn(async () => ({
      error: "Die PIN hat vier bis acht Ziffern.",
    }));
    render(<DevicePinPanel set onSave={onSave} />);
    await userEvent.type(screen.getByLabelText(/Neue Tablet-PIN/), "4711");
    await userEvent.type(screen.getByLabelText(/wiederholen/), "4712");
    expect(screen.getByText("Die beiden PINs sind verschieden.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Tablet-PIN speichern" }),
    ).toBeDisabled();

    await userEvent.clear(screen.getByLabelText(/wiederholen/));
    await userEvent.type(screen.getByLabelText(/wiederholen/), "4711");
    await userEvent.click(
      screen.getByRole("button", { name: "Tablet-PIN speichern" }),
    );
    expect(
      await screen.findByText("Die PIN hat vier bis acht Ziffern."),
    ).toBeVisible();
  });
});
