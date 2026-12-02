import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/app/action-result";
import { render, screen, within } from "@/test/render";
import { VehicleForm, type VehicleFormProps } from "./VehicleForm";

const OV = { id: "u1", name: "OV Musterstadt", active: true };
const OLD_OV = { id: "u2", name: "OV Alt", active: false };

function setup(over: Partial<VehicleFormProps> = {}) {
  const props: VehicleFormProps = {
    initial: null,
    units: [OV, OLD_OV],
    vehicleTypes: ["KTW", "RTW", "RTW-I"],
    traccarDevices: [
      { id: 7, label: "GPS RTW (ID 7)" },
      { id: 8, label: "GPS KTW (ID 8)" },
    ],
    submitLabel: "Anlegen",
    onSubmit: vi.fn(async (): Promise<ActionResult> => ({})),
    ...over,
  };
  render(<VehicleForm {...props} />);
  return props;
}

async function choose(label: string, option: RegExp | string) {
  await userEvent.click(screen.getByRole("combobox", { name: label }));
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

describe("VehicleForm", () => {
  it("sends a new Fahrzeug with Gliederung, crew and Traccar device", async () => {
    const props = setup();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Funkrufname" }),
      "Rotkreuz Musterstadt 83/1",
    );
    await choose("Typ", "RTW");
    await choose("Gliederung", "OV Musterstadt");
    await userEvent.clear(screen.getByRole("textbox", { name: "UF" }));
    await userEvent.type(screen.getByRole("textbox", { name: "UF" }), "1");
    await userEvent.clear(screen.getByRole("textbox", { name: "E" }));
    await userEvent.type(screen.getByRole("textbox", { name: "E" }), "2");
    await choose("Traccar-Gerät", /GPS RTW/);

    await userEvent.click(screen.getByRole("button", { name: "Anlegen" }));

    expect(props.onSubmit).toHaveBeenCalledWith({
      callSign: "Rotkreuz Musterstadt 83/1",
      vehicleType: "RTW",
      organizationalUnitId: "u1",
      defaultCrew: { leaders: 0, subLeaders: 1, crew: 2 },
      composition: null,
      traccarDeviceId: 7,
    });
  });

  it("offers only active Gliederungen, plus the one the Fahrzeug already has", async () => {
    setup();
    await userEvent.click(screen.getByRole("combobox", { name: "Gliederung" }));
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent),
    ).toEqual(["OV Musterstadt"]);
  });

  it("keeps a deactivated Gliederung the Fahrzeug already has", async () => {
    setup({
      initial: {
        callSign: "Rotkreuz 83/1",
        vehicleType: "KTW",
        organizationalUnitId: "u2",
        defaultCrew: { leaders: 0, subLeaders: 0, crew: 2 },
        composition: null,
        traccarDeviceId: null,
      },
    });
    expect(screen.getByRole("combobox", { name: "Gliederung" })).toHaveValue(
      "OV Alt (deaktiviert)",
    );
  });

  it("says so when Traccar is not set up, and offers no device", () => {
    setup({ traccarDevices: null });
    expect(
      screen.queryByRole("combobox", { name: "Traccar-Gerät" }),
    ).toBeNull();
    expect(screen.getByText("Traccar ist nicht eingerichtet.")).toBeVisible();
  });

  it("sets a taktisches Zeichen in its own dialog", async () => {
    const props = setup();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Funkrufname" }),
      "Rotkreuz 83/1",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Taktisches Zeichen festlegen" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Taktisches Zeichen",
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Übernehmen" }),
    );
    expect(
      screen.getByRole("img", { name: "Taktisches Zeichen" }),
    ).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    expect(vi.mocked(props.onSubmit).mock.calls[0][0].composition).toEqual({
      organisation: "hilfsorganisation",
      grundzeichen: "taktische-formation",
    });
  });

  it("shows a refusal and keeps the input", async () => {
    setup({
      onSubmit: async () => ({
        error: "Ein Fahrzeug mit dem Funkrufnamen „X“ gibt es schon.",
      }),
    });
    await userEvent.type(
      screen.getByRole("textbox", { name: "Funkrufname" }),
      "X",
    );
    await userEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    expect(
      await screen.findByText(
        "Ein Fahrzeug mit dem Funkrufnamen „X“ gibt es schon.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Funkrufname" })).toHaveValue(
      "X",
    );
  });

  it("offers the Fahrzeugarten from the Stammdaten and keeps a deactivated one", async () => {
    setup({
      initial: {
        callSign: "Rotkreuz 83/1",
        vehicleType: "GW-San alt",
        organizationalUnitId: null,
        defaultCrew: { leaders: 0, subLeaders: 1, crew: 2 },
        composition: null,
        traccarDeviceId: null,
      },
    });

    await userEvent.click(screen.getByRole("combobox", { name: "Typ" }));

    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "KTW",
      "RTW",
      "RTW-I",
      "GW-San alt (deaktiviert)",
    ]);
  });
});
