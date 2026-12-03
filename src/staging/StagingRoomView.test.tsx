import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@/test/render";
import {
  StagingRoomView,
  type StagingRoomViewProps,
  type StayView,
} from "./StagingRoomView";

const NOW = Date.now();
const minutesAgo = (minutes: number) =>
  new Date(NOW - minutes * 60_000).toISOString();

const LF: StayView = {
  id: "s1",
  callSign: "Florian Steinheim 1/44",
  vehicleType: "LF 20",
  organizationalUnitName: "FF Steinheim",
  crew: { leaders: 1, subLeaders: 1, crew: 7 },
  foreign: true,
  arrivedAt: minutesAgo(25),
  contactName: "Gruppenführer Maier",
  contactPhone: "0170 1234567",
  note: null,
  departedAt: null,
  departure: null,
};

const KTW_GONE: StayView = {
  ...LF,
  id: "s2",
  callSign: "RK 85/1",
  vehicleType: "KTW",
  organizationalUnitName: null,
  crew: { leaders: 0, subLeaders: 0, crew: 2 },
  foreign: false,
  contactName: null,
  contactPhone: null,
  departedAt: minutesAgo(5),
  departure: "an Einsatz 3",
};

function setup(over: Partial<StagingRoomViewProps> = {}) {
  const props: StagingRoomViewProps = {
    frameOperationId: "op1",
    frameOperationName: "Stadtlauf",
    room: { id: "r1", name: "BR Nord" },
    readOnly: false,
    stays: [LF, KTW_GONE],
    incidents: [{ id: "i3", number: 3, title: "Brand Lagerhalle" }],
    otherRooms: [{ id: "r2", name: "BR Süd" }],
    vehicleTypes: ["KTW", "LF 20", "RTW"],
    knownVehicles: [
      {
        callSign: "RK 83/1",
        vehicleType: "RTW",
        organizationalUnitName: "OV Steinheim",
        crew: { leaders: 0, subLeaders: 1, crew: 2 },
      },
    ],
    organizationalUnitNames: ["OV Steinheim"],
    onAccept: vi.fn(async () => ({})),
    onDepart: vi.fn(async () => ({})),
    eventsHook: () => ({ connected: true }),
    ...over,
  };
  render(<StagingRoomView {...props} />);
  return props;
}

const region = (name: string) => screen.getByRole("region", { name });

describe("StagingRoomView", () => {
  it("heads with the room, its vehicles and their strength", () => {
    setup();

    expect(screen.getByRole("heading", { name: "BR Nord" })).toBeVisible();
    expect(screen.getByText(/1 Fahrzeug im Raum/)).toBeVisible();
    expect(screen.getByText(/1 Fahrzeug im Raum/)).toHaveTextContent("1/1/7/9");
  });

  it("leads back to the Lageansicht and listens to its events", () => {
    const eventsHook = vi.fn(() => ({ connected: true }));
    setup({ eventsHook });
    expect(screen.getByRole("link", { name: /Stadtlauf/ })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/rahmeneinsaetze\//),
    );
    expect(eventsHook).toHaveBeenCalledWith(
      expect.stringMatching(/^\/rahmeneinsaetze\/.+\/events$/),
      expect.any(Function),
    );
  });

  it("offers a Raumgerät no way out of the room and listens under /raum", () => {
    const eventsHook = vi.fn(() => ({ connected: true }));
    setup({ eventsHook, device: { label: "Raumgerät 2" } });
    expect(screen.queryByRole("link", { name: /Stadtlauf/ })).toBeNull();
    expect(
      screen
        .queryAllByRole("link")
        .filter((l) => !l.getAttribute("href")?.startsWith("tel:")),
    ).toEqual([]);
    expect(screen.getByText("Raumgerät 2")).toBeVisible();
    expect(eventsHook).toHaveBeenCalledWith(
      "/raum/events",
      expect.any(Function),
    );
  });

  it("offers a Kurzhilfe for the room", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Kurzhilfe" }));
    const dialog = within(
      await screen.findByRole("dialog", { name: "Kurzhilfe" }),
    );
    expect(
      dialog.getByRole("button", { name: "Bereitstellungsraum" }),
    ).toHaveAttribute("aria-expanded", "true");
  });

  it("lists the vehicles in the room with how long they wait and their contact", () => {
    setup();

    const inRoom = region("Im Raum");
    const card = within(inRoom).getByRole("listitem", {
      name: "Florian Steinheim 1/44",
    });
    expect(card).toHaveTextContent("LF 20 · FF Steinheim");
    expect(card).toHaveTextContent("seit 25 min");
    expect(
      within(card).getByRole("link", { name: "0170 1234567" }),
    ).toHaveAttribute("href", "tel:01701234567");
  });

  it("keeps departed vehicles folded away until asked", async () => {
    setup();

    expect(screen.getByText(/an Einsatz 3/)).not.toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: /Abgerückt \(1\)/ }),
    );

    await waitFor(() => expect(screen.getByText(/an Einsatz 3/)).toBeVisible());
  });

  it("accepts a vehicle with only call sign, type and crew", async () => {
    const props = setup();
    const form = region("Fahrzeug annehmen");

    await userEvent.type(
      within(form).getByRole("combobox", { name: "Funkrufname" }),
      "Florian Murr 2/11",
    );
    await userEvent.type(
      within(form).getByRole("combobox", { name: "Fahrzeugart" }),
      "MTF",
    );
    await userEvent.clear(within(form).getByRole("textbox", { name: "E" }));
    await userEvent.type(within(form).getByRole("textbox", { name: "E" }), "5");
    await userEvent.click(
      within(form).getByRole("button", { name: "Annehmen" }),
    );

    expect(props.onAccept).toHaveBeenCalledWith({
      callSign: "Florian Murr 2/11",
      vehicleType: "MTF",
      organizationalUnitName: null,
      crew: { leaders: 0, subLeaders: 0, crew: 5 },
      arrivedAt: null,
      contactName: null,
      contactPhone: null,
      note: null,
    });
    expect(
      within(form).getByRole("combobox", { name: "Funkrufname" }),
    ).toHaveValue("");
  });

  it("fills in type, Gliederung and crew of a vehicle from the Stammdaten", async () => {
    setup();
    const form = region("Fahrzeug annehmen");

    await userEvent.type(
      within(form).getByRole("combobox", { name: "Funkrufname" }),
      "RK 83",
    );
    await userEvent.click(screen.getByRole("option", { name: "RK 83/1" }));

    expect(
      within(form).getByRole("combobox", { name: "Fahrzeugart" }),
    ).toHaveValue("RTW");
    expect(within(form).getByRole("textbox", { name: "UF" })).toHaveValue("1");
    expect(within(form).getByText("Aus den Stammdaten")).toBeVisible();
  });

  it("shows a refusal and keeps what was typed", async () => {
    setup({
      onAccept: vi.fn(async () => ({ error: "Der Funkrufname fehlt." })),
    });
    const form = region("Fahrzeug annehmen");

    await userEvent.type(
      within(form).getByRole("combobox", { name: "Fahrzeugart" }),
      "MTF",
    );
    await userEvent.click(
      within(form).getByRole("button", { name: "Annehmen" }),
    );

    expect(await screen.findByText("Der Funkrufname fehlt.")).toBeVisible();
    expect(
      within(form).getByRole("combobox", { name: "Fahrzeugart" }),
    ).toHaveValue("MTF");
  });

  it("records a departure to an Einsatz", async () => {
    const props = setup();

    await userEvent.click(
      within(region("Im Raum")).getByRole("button", {
        name: "Abgang Florian Steinheim 1/44",
      }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Abgang Florian Steinheim 1/44",
    });
    await userEvent.click(
      within(dialog).getByRole("radio", { name: "An Einsatz" }),
    );
    await userEvent.click(
      within(dialog).getByRole("combobox", { name: "Einsatz" }),
    );
    await userEvent.click(
      screen.getByRole("option", { name: "E 3 Brand Lagerhalle" }),
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abgang erfassen" }),
    );

    expect(props.onDepart).toHaveBeenCalledWith(
      "s1",
      { kind: "einsatz", incidentId: "i3" },
      null,
    );
  });

  it("records a release without further questions", async () => {
    const props = setup();

    await userEvent.click(
      within(region("Im Raum")).getByRole("button", {
        name: "Abgang Florian Steinheim 1/44",
      }),
    );
    const dialog = screen.getByRole("dialog");
    await userEvent.click(
      within(dialog).getByRole("radio", { name: "Entlassen" }),
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abgang erfassen" }),
    );

    expect(props.onDepart).toHaveBeenCalledWith(
      "s1",
      { kind: "entlassen" },
      null,
    );
  });

  it("offers neither accepting nor departures once the Rahmeneinsatz is closed", () => {
    setup({ readOnly: true });

    expect(
      screen.queryByRole("region", { name: "Fahrzeug annehmen" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: /^Abgang/ })).toBeNull();
  });
});
