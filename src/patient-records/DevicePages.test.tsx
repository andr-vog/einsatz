import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { LockScreen } from "./DevicePages";

describe("LockScreen", () => {
  it("unlocks a UHS-Gerät with a typed name and the PIN of the device", async () => {
    const onUnlock = vi.fn(async () => ({}));
    render(
      <LockScreen deviceLabel="UHS 1 · UHS-Gerät 1" onUnlock={onUnlock} />,
    );

    await userEvent.type(
      screen.getByRole("textbox", { name: /Wer bedient das Gerät/ }),
      "Anna",
    );
    await userEvent.type(screen.getByLabelText(/^PIN/), "4711");
    await userEvent.click(screen.getByRole("button", { name: "Entsperren" }));

    expect(onUnlock).toHaveBeenCalledWith("4711", "Anna");
  });

  it("unlocks a UHS-Tablet with a person of its UHS and her Tablet-PIN", async () => {
    const onUnlock = vi.fn(async () => ({}));
    render(
      <LockScreen
        deviceLabel="UHS Markt · UHS-Tablet-1"
        onUnlock={onUnlock}
        operators={[
          { userId: "u1", name: "Ute Leitung (STM)", hasPin: true },
          { userId: "u2", name: "Max Muster (GRO)", hasPin: false },
        ]}
      />,
    );
    const unlock = screen.getByRole("button", { name: "Entsperren" });
    expect(unlock).toBeDisabled();

    await userEvent.click(
      screen.getByRole("combobox", { name: /Wer bedient das Tablet/ }),
    );
    await userEvent.click(
      await screen.findByRole("option", {
        name: "Max Muster (GRO) (ohne Tablet-PIN)",
      }),
    );
    expect(screen.getByText(/hat noch keine Tablet-PIN/)).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("combobox", { name: /Wer bedient das Tablet/ }),
    );
    await userEvent.click(
      await screen.findByRole("option", { name: "Ute Leitung (STM)" }),
    );
    await userEvent.type(screen.getByLabelText(/^Deine Tablet-PIN/), "2468");
    await userEvent.click(unlock);

    expect(onUnlock).toHaveBeenCalledWith("2468", "u1");
  });

  it("takes the only person of the UHS without asking", async () => {
    const onUnlock = vi.fn(async () => ({}));
    render(
      <LockScreen
        deviceLabel="UHS Markt · UHS-Tablet-1"
        onUnlock={onUnlock}
        operators={[{ userId: "u1", name: "Ute Leitung (STM)", hasPin: true }]}
      />,
    );

    expect(
      screen.getByRole("combobox", { name: /Wer bedient das Tablet/ }),
    ).toHaveValue("Ute Leitung (STM)");
    await userEvent.type(screen.getByLabelText(/^Deine Tablet-PIN/), "2468");
    await userEvent.click(screen.getByRole("button", { name: "Entsperren" }));
    expect(onUnlock).toHaveBeenCalledWith("2468", "u1");
  });

  it("says when nobody is assigned to the UHS", () => {
    render(
      <LockScreen
        deviceLabel="UHS Markt · UHS-Tablet-1"
        onUnlock={vi.fn()}
        operators={[]}
      />,
    );
    expect(screen.getByText(/niemand eingeteilt/)).toBeInTheDocument();
  });
});
