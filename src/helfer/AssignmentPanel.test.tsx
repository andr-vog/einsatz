import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/app/action-result";
import { render, screen, waitFor, within } from "@/test/render";
import {
  type AssignmentBoardView,
  AssignmentPanel,
  type AssignmentPanelProps,
} from "./AssignmentPanel";

const VICO = {
  userId: "u1",
  displayName: "Vico Vogelgesang (STM)",
  hasAccess: true,
};
const LEA = { userId: "u2", displayName: "Lea Lang (STM)", hasAccess: false };

const BOARD: AssignmentBoardView = {
  present: [VICO],
  fuehrung: [],
  vehicles: [
    {
      id: "v1",
      callSign: "RK 83/1",
      vehicleType: "RTW",
      trupp: false,
      crew: { leaders: 0, subLeaders: 1, crew: 1 },
      crewByHand: false,
      people: [{ ...LEA, function: "fahrzeugfuehrer", strength: "UF" }],
    },
    {
      id: "v2",
      callSign: "RK 83/90",
      vehicleType: "Sanitätstrupp",
      trupp: true,
      crew: { leaders: 0, subLeaders: 0, crew: 3 },
      crewByHand: true,
      people: [],
    },
  ],
  stations: [{ id: "s1", name: "UHS Markt", kind: "uhs", people: [] }],
};

function setup(over: Partial<AssignmentPanelProps> = {}) {
  const props: AssignmentPanelProps = {
    board: BOARD,
    absent: [{ userId: "u3", displayName: "Anna Alt (MAN)", hasAccess: true }],
    onAssign: vi.fn(async (): Promise<ActionResult> => ({})),
    onEnd: vi.fn(async (): Promise<ActionResult> => ({})),
    onAddPresent: vi.fn(async (): Promise<ActionResult> => ({})),
    onCrewFromAssignments: vi.fn(async (): Promise<ActionResult> => ({})),
    ...over,
  };
  render(<AssignmentPanel {...props} />);
  return props;
}

const card = (name: string) => screen.getByLabelText(name);

describe("AssignmentPanel", () => {
  it("shows who is present and where people are assigned", () => {
    setup();
    expect(
      within(card("Anwesend")).getByText("Vico Vogelgesang (STM)"),
    ).toBeVisible();
    const rtw = card("RK 83/1");
    expect(within(rtw).getByText("Lea Lang (STM)")).toBeVisible();
    expect(within(rtw).getByText("Fahrzeugführer (UF)")).toBeVisible();
    expect(within(rtw).getByText("ohne Zugang")).toBeVisible();
    expect(within(card("RK 83/90")).getByText("Trupp")).toBeVisible();
    expect(within(card("RK 83/90")).getByText("von Hand")).toBeVisible();
    expect(
      within(card("UHS Markt")).getByText("Niemand eingeteilt"),
    ).toBeVisible();
  });

  it("assigns a present Helfer to a Trupp as Truppführer", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("button", { name: "Einteilung Vico Vogelgesang (STM)" }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Einteilen" }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(
      within(dialog).getByRole("combobox", { name: "Stelle" }),
    );
    await userEvent.click(
      await screen.findByRole("option", { name: "RK 83/90 (Sanitätstrupp)" }),
    );
    await userEvent.click(within(dialog).getByText("Truppführer"));
    await userEvent.click(within(dialog).getByText("F"));
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Einteilen" }),
    );

    expect(props.onAssign).toHaveBeenCalledWith({
      userId: "u1",
      target: { place: "fahrzeug", vehicleId: "v2" },
      function: "fahrzeugfuehrer",
      strength: "F",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("ends an Einteilung and sends someone home", async () => {
    const props = setup();
    const menu = () =>
      userEvent.click(
        screen.getByRole("button", { name: "Einteilung Lea Lang (STM)" }),
      );
    await menu();
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Einteilung beenden" }),
    );
    expect(props.onEnd).toHaveBeenCalledWith("u2", false);
    await menu();
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Nicht mehr anwesend" }),
    );
    expect(props.onEnd).toHaveBeenCalledWith("u2", true);
  });

  it("adds someone as present and takes the Besatzung from the Einteilung", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("combobox", { name: "Person eintragen" }),
    );
    await userEvent.click(
      await screen.findByRole("option", { name: "Anna Alt (MAN)" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Eintragen" }));
    expect(props.onAddPresent).toHaveBeenCalledWith("u3");

    await userEvent.click(
      screen.getByRole("button", {
        name: "Besatzung aus Einteilung übernehmen",
      }),
    );
    expect(props.onCrewFromAssignments).toHaveBeenCalledWith("v2");
  });

  it("only shows when read-only", () => {
    setup({ readOnly: true });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("allocates a display, also one from another Rahmeneinsatz, and ends an allocation", async () => {
    const devices = {
      allocated: [{ userId: "d1", name: "ELW-Anzeige", elsewhere: null }],
      available: [{ userId: "d2", name: "Saal-TV", elsewhere: "2026-013" }],
      onAllocate: vi.fn(async (): Promise<ActionResult> => ({})),
      onEnd: vi.fn(async (): Promise<ActionResult> => ({})),
    };
    setup({ devices });
    const displays = card("Anzeigen");
    expect(within(displays).getByText("ELW-Anzeige")).toBeVisible();
    expect(within(displays).getByText("zeigt das Dashboard")).toBeVisible();

    await userEvent.click(
      within(displays).getByRole("combobox", { name: "Anzeige zuteilen" }),
    );
    await userEvent.click(
      await screen.findByRole("option", { name: "Saal-TV (bei 2026-013)" }),
    );
    await userEvent.click(
      within(displays).getByRole("button", { name: "Zuteilen" }),
    );
    expect(devices.onAllocate).toHaveBeenCalledWith("d2");

    await userEvent.click(
      within(displays).getByRole("button", { name: "Zuteilung beenden" }),
    );
    expect(devices.onEnd).toHaveBeenCalledWith("d1");
  });

  it("shows no Anzeigen card without displays to show", () => {
    setup({
      readOnly: true,
      devices: {
        allocated: [],
        available: [{ userId: "d2", name: "Saal-TV", elsewhere: null }],
        onAllocate: vi.fn(),
        onEnd: vi.fn(),
      },
    });
    expect(screen.queryByLabelText("Anzeigen")).toBeNull();
  });
});
