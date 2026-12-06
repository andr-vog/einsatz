import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/app/action-result";
import { render, screen } from "@/test/render";
import { ForeignVehicleForm } from "./ForeignVehicleForm";

function setup(result: ActionResult = {}) {
  const onSubmit = vi.fn(async (): Promise<ActionResult> => result);
  const onDone = vi.fn();
  render(
    <ForeignVehicleForm
      vehicleTypes={["RTW", "KTW"]}
      organizationalUnitNames={["OV Musterstadt"]}
      submitLabel="Einsetzen"
      onSubmit={onSubmit}
      onDone={onDone}
    />,
  );
  return { onSubmit, onDone };
}

describe("ForeignVehicleForm", () => {
  it("sends Funkrufname, Fahrzeugart, Organisation and Besatzung, trimmed", async () => {
    const { onSubmit, onDone } = setup();

    await userEvent.type(
      screen.getByLabelText("Funkrufname"),
      " Florian Remseck 1/83-1 ",
    );
    await userEvent.type(
      screen.getByRole("combobox", { name: "Fahrzeugart" }),
      "HLF",
    );
    await userEvent.type(
      screen.getByRole("combobox", { name: "Organisation / Einheit" }),
      "FF Remseck",
    );
    await userEvent.clear(screen.getByLabelText("E"));
    await userEvent.type(screen.getByLabelText("E"), "7");
    await userEvent.click(screen.getByRole("button", { name: "Einsetzen" }));

    expect(onSubmit).toHaveBeenCalledWith({
      callSign: "Florian Remseck 1/83-1",
      vehicleType: "HLF",
      organizationalUnitName: "FF Remseck",
      composition: null,
      crew: { leaders: 0, subLeaders: 0, crew: 7 },
    });
    expect(onDone).toHaveBeenCalled();
  });

  it("sends no Organisation when left empty", async () => {
    const { onSubmit } = setup();

    await userEvent.type(screen.getByLabelText("Funkrufname"), "Akkon 1");
    await userEvent.type(
      screen.getByRole("combobox", { name: "Fahrzeugart" }),
      "RTW",
    );
    await userEvent.click(screen.getByRole("button", { name: "Einsetzen" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ organizationalUnitName: null }),
    );
  });

  it("asks for Funkrufname and Fahrzeugart before sending", async () => {
    const { onSubmit } = setup();

    await userEvent.click(screen.getByRole("button", { name: "Einsetzen" }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(
      screen.getByText("Funkrufname und Fahrzeugart angeben."),
    ).toBeVisible();
  });

  it("shows the error and stays open when the server refuses", async () => {
    const { onDone } = setup({
      error: "Das Fahrzeug „X“ ist bereits eingesetzt.",
    });

    await userEvent.type(screen.getByLabelText("Funkrufname"), "X");
    await userEvent.type(
      screen.getByRole("combobox", { name: "Fahrzeugart" }),
      "RTW",
    );
    await userEvent.click(screen.getByRole("button", { name: "Einsetzen" }));

    expect(
      await screen.findByText("Das Fahrzeug „X“ ist bereits eingesetzt."),
    ).toBeVisible();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("sends the tactical sign chosen in the form itself", async () => {
    const { onSubmit } = setup();

    await userEvent.type(screen.getByLabelText("Funkrufname"), "Akkon 1");
    await userEvent.type(
      screen.getByRole("combobox", { name: "Fahrzeugart" }),
      "RTW",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Taktisches Zeichen festlegen" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Zeichen übernehmen" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Einsetzen" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        composition: expect.objectContaining({
          grundzeichen: "taktische-formation",
        }),
      }),
    );
    expect(
      screen.getByRole("img", { name: "Taktisches Zeichen" }),
    ).toBeVisible();
  });
});
