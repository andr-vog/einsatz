import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import { StagingPanel, type StagingPanelProps } from "./StagingPanel";

const stay = (over: Partial<StagingPanelProps["stays"][number]> = {}) => ({
  id: "s1",
  stationId: "r1",
  callSign: "Florian 1/44",
  vehicleType: "LF 20",
  organizationalUnitName: null,
  crew: { leaders: 1, subLeaders: 1, crew: 7 },
  foreign: true,
  arrivedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
  contactName: null,
  contactPhone: null,
  note: null,
  departedAt: null,
  departure: null,
  ...over,
});

function setup(over: Partial<StagingPanelProps> = {}) {
  const props: StagingPanelProps = {
    rooms: [
      { id: "r1", name: "BR Nord" },
      { id: "r2", name: "BR Süd" },
    ],
    stays: [
      stay(),
      stay({ id: "s2", stationId: "r2", callSign: "RK 83/1", foreign: false }),
    ],
    readOnly: false,
    incidents: [{ id: "i1", number: 1, title: "Brand" }],
    vehicleTypes: ["LF 20"],
    knownVehicles: [],
    organizationalUnitNames: [],
    onAccept: vi.fn(async () => ({})),
    onDepart: vi.fn(async () => ({})),
    ...over,
  };
  render(<StagingPanel {...props} />);
  return props;
}

const room = (name: string) => screen.getByRole("region", { name });

describe("StagingPanel", () => {
  it("shows each Bereitstellungsraum with the vehicles in it", () => {
    setup();

    expect(
      within(room("BR Nord")).getByText("1 Fahrzeug im Raum", { exact: false }),
    ).toBeVisible();
    expect(
      within(room("BR Nord")).getByRole("listitem", { name: "Florian 1/44" }),
    ).toBeVisible();
    expect(
      within(room("BR Süd")).getByRole("listitem", { name: "RK 83/1" }),
    ).toBeVisible();
  });

  it("keeps the arrival form folded until asked and accepts into that room", async () => {
    const props = setup();
    const nord = room("BR Nord");
    expect(
      within(nord).queryByRole("region", { name: "Fahrzeug annehmen" }),
    ).toBeNull();

    await userEvent.click(
      within(nord).getByRole("button", { name: "Fahrzeug annehmen" }),
    );
    const form = within(nord).getByRole("region", {
      name: "Fahrzeug annehmen",
    });
    await userEvent.type(
      within(form).getByRole("combobox", { name: "Funkrufname" }),
      "Florian 2/11",
    );
    await userEvent.type(
      within(form).getByRole("combobox", { name: "Fahrzeugart" }),
      "MTF",
    );
    await userEvent.click(
      within(form).getByRole("button", { name: "Annehmen" }),
    );

    expect(props.onAccept).toHaveBeenCalledWith(
      "r1",
      expect.objectContaining({ callSign: "Florian 2/11" }),
    );
  });

  it("offers the other rooms as targets of a departure", async () => {
    setup();

    await userEvent.click(
      within(room("BR Nord")).getByRole("button", {
        name: "Abgang Florian 1/44",
      }),
    );

    expect(
      screen.getByRole("radio", { name: "In anderen Bereitstellungsraum" }),
    ).toBeVisible();
  });
});
