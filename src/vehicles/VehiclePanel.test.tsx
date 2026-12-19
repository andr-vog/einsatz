import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/app/action-result";
import { dataTransfer } from "@/test/data-transfer";
import { fireEvent, render, screen, waitFor, within } from "@/test/render";
import {
  VehiclePanel,
  type VehiclePanelProps,
  type VehicleView,
} from "./VehiclePanel";

const RTW: VehicleView = {
  id: "ov1",
  callSign: "RK 83/1",
  vehicleType: "RTW",
  organizationalUnitName: "OV Musterstadt",
  crew: { leaders: 0, subLeaders: 1, crew: 2 },
  status: 2,
  statusChangedAt: "2026-11-29T09:15:00Z",
  speechRequest: null,
  mapSymbolId: null,
};
const KTW: VehicleView = {
  ...RTW,
  id: "ov2",
  callSign: "RK 85/1",
  vehicleType: "KTW",
  organizationalUnitName: null,
  crew: { leaders: 0, subLeaders: 0, crew: 2 },
  status: 3,
  mapSymbolId: "s1",
};

const ok = () => vi.fn(async (): Promise<ActionResult> => ({}));

function setup(over: Partial<VehiclePanelProps> = {}) {
  const props: VehiclePanelProps = {
    vehicles: [RTW, KTW],
    deployable: [
      {
        id: "v9",
        callSign: "RK 86/1",
        vehicleType: "NEF",
        organizationalUnitName: null,
        deployedIn: [],
        blocked: false,
      },
      {
        id: "v10",
        callSign: "RK 87/1",
        vehicleType: "KTW",
        organizationalUnitName: null,
        deployedIn: ["Marathon"],
        blocked: true,
      },
    ],
    canLead: true,
    readOnly: false,
    symbols: [
      { id: "s1", label: "85-1" },
      { id: "s2", label: "Zugtrupp" },
    ],
    stationsTotal: {
      leaders: 1,
      subLeaders: 2,
      crew: 6,
      additionalPersonnel: 0,
      stationCount: 2,
      oldestReportedAt: null,
    },
    onDeploy: ok(),
    onRelease: ok(),
    onSetStatus: ok(),
    onRequestSpeech: ok(),
    onAcknowledgeSpeech: ok(),
    onSetCrew: ok(),
    onLinkSymbol: ok(),
    onCreateSymbol: ok(),
    incidents: [
      { id: "i1", number: 1, title: "Verletzter Läufer" },
      { id: "i2", number: 2, title: "Kreislauf" },
    ],
    onAssignIncident: ok(),
    onReturnToPool: ok(),
    ...over,
  };
  const { rerender } = render(<VehiclePanel {...props} />);
  rerenderPanel = (next) => rerender(<VehiclePanel {...next} />);
  return props;
}

let rerenderPanel: (props: VehiclePanelProps) => void;

const row = (callSign: string) =>
  screen.getByRole("listitem", { name: callSign });
const openActions = (callSign: string) =>
  userEvent.click(
    within(row(callSign)).getByRole("button", {
      name: `Aktionen für ${callSign}`,
    }),
  );

describe("VehiclePanel in an Einzeleinsatz", () => {
  it("adds a vehicle instead of deploying it", async () => {
    const props = setup({ singleIncident: true, incidents: [] });
    await userEvent.click(
      screen.getByRole("button", { name: "Fahrzeug hinzufügen" }),
    );
    await userEvent.click(screen.getByRole("combobox", { name: "Fahrzeug" }));
    await userEvent.click(screen.getByRole("option", { name: /RK 86\/1/ }));
    await userEvent.click(screen.getByRole("button", { name: "Hinzufügen" }));
    expect(props.onDeploy).toHaveBeenCalledWith("v9");
  });

  it("removes a vehicle, and offers no Einsatz to assign nor the pool", async () => {
    const props = setup({
      singleIncident: true,
      incidents: [],
      vehicles: [{ ...RTW, incidentId: "i1" }],
    });
    expect(within(row("RK 83/1")).queryByText(/^E 1/)).toBeNull();
    await openActions("RK 83/1");
    expect(
      screen.queryByRole("menuitem", { name: /Einsatz zuweisen/ }),
    ).toBeNull();
    expect(
      screen.queryByRole("menuitem", { name: /Zurück in den Pool/ }),
    ).toBeNull();
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Entfernen …" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Fahrzeug entfernen",
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Entfernen" }),
    );
    expect(props.onRelease).toHaveBeenCalledWith("ov1");
  });
});

describe("VehiclePanel", () => {
  it("lists every vehicle with type, Gliederung, status, Besatzung and the time of its status", () => {
    setup();
    expect(row("RK 83/1")).toHaveTextContent(
      /RK 83\/1.*RTW.*OV Musterstadt.*2.*0\/1\/2\/3.*seit 10:15/,
    );
    // Der Status als Ziffer, sein Text nur im Tooltip.
    expect(row("RK 83/1")).not.toHaveTextContent("Einsatzbereit");
    expect(
      within(row("RK 83/1")).getByRole("button", {
        name: "Status 2 – Einsatzbereit auf Wache, ändern",
      }),
    ).toBeVisible();
    expect(
      within(row("RK 85/1")).getByText("Kartenzeichen „85-1“"),
    ).toBeVisible();
    // Ohne Kartenzeichen steht dazu nichts, statt an jeder Karte „kein“.
    expect(row("RK 83/1")).not.toHaveTextContent("Kartenzeichen");
  });

  it("puts the Live-Punkt of the linked Kartenzeichen before the Funkrufname", () => {
    setup({
      vehicles: [
        { ...RTW, live: "live" },
        { ...KTW, live: "none" },
      ],
    });
    expect(
      within(row("RK 83/1")).getByRole("img", { name: "Position aktuell" }),
    ).toBeVisible();
    expect(
      within(row("RK 85/1")).getByRole("img", { name: "ohne Ortung" }),
    ).toBeVisible();
  });

  it("counts the vehicles per status as compact tiles, leaving out empty states", () => {
    setup({ vehicles: [RTW, KTW, { ...KTW, id: "ov3", callSign: "RK 86/1" }] });
    const sums = screen.getByRole("region", { name: "Summen" });
    const tiles = within(sums).getAllByRole("listitem");
    expect(tiles.map((t) => t.getAttribute("aria-label"))).toEqual([
      "Status 2 – Einsatzbereit auf Wache: 1 Fahrzeug",
      "Status 3 – Einsatz übernommen: 2 Fahrzeuge",
    ]);
    expect(tiles.map((t) => t.textContent)).toEqual(["21", "32"]);
    // Der Statustext steht nur im Tooltip und im Auswahlmenü.
    expect(sums).not.toHaveTextContent("Einsatzbereit");
  });

  it("counts the vehicles beside the Stellen, never into one sum", () => {
    setup();
    const sums = screen.getByRole("region", { name: "Summen" });
    expect(sums).toHaveTextContent(/Fahrzeuge: 2/);
    expect(sums).toHaveTextContent(
      /Stellen: 2 \(1\/2\/6\/9, \+0 zusätzlich, 9 Personen\)/,
    );
    expect(sums).not.toHaveTextContent("0/1/2/3");
  });

  describe("Stärke unter den Fahrzeugen", () => {
    const strength = () => screen.getByRole("region", { name: "Stärke" });

    it("shows the Stärke of all vehicles while none is chosen", () => {
      setup();

      expect(strength()).toHaveTextContent("Alle 2 Fahrzeuge: 0/1/4/5");
      expect(
        within(strength()).queryByRole("button", { name: "Auswahl aufheben" }),
      ).toBeNull();
    });

    it("shows the Stärke of the vehicles ticked and clears the choice", async () => {
      setup();

      await userEvent.click(
        screen.getByRole("checkbox", { name: "RK 83/1 auswählen" }),
      );
      expect(strength()).toHaveTextContent("1 ausgewählt: 0/1/2/3");
      await userEvent.click(
        screen.getByRole("checkbox", { name: "RK 85/1 auswählen" }),
      );
      expect(strength()).toHaveTextContent("2 ausgewählt: 0/1/4/5");

      await userEvent.click(
        within(strength()).getByRole("button", { name: "Auswahl aufheben" }),
      );
      expect(strength()).toHaveTextContent("Alle 2 Fahrzeuge: 0/1/4/5");
      expect(
        screen.getByRole("checkbox", { name: "RK 83/1 auswählen" }),
      ).not.toBeChecked();
    });

    it("chooses a vehicle with Strg+Klick or Cmd+Klick on its card", async () => {
      setup();
      const user = userEvent.setup();

      await user.keyboard("{Control>}");
      await user.click(row("RK 85/1"));
      await user.keyboard("{/Control}");
      expect(strength()).toHaveTextContent("1 ausgewählt: 0/0/2/2");

      await user.keyboard("{Meta>}");
      await user.click(row("RK 85/1"));
      await user.keyboard("{/Meta}");
      expect(strength()).toHaveTextContent("Alle 2 Fahrzeuge");
    });

    it("chooses nothing on a plain click on the card", async () => {
      setup();

      await userEvent.click(row("RK 85/1"));

      expect(strength()).toHaveTextContent("Alle 2 Fahrzeuge");
    });
  });

  it("counts the additional personnel of the Stellen as the Stärke view does", () => {
    setup({
      stationsTotal: {
        leaders: 1,
        subLeaders: 2,
        crew: 6,
        additionalPersonnel: 2,
        stationCount: 2,
        oldestReportedAt: null,
      },
    });
    const sums = screen.getByRole("region", { name: "Summen" });
    expect(sums).toHaveTextContent(
      /Stellen: 2 \(1\/2\/6\/9, \+2 zusätzlich, 11 Personen\)/,
    );
  });

  it("leaves the Stellen out while none reports anyone", () => {
    setup({
      stationsTotal: {
        leaders: 0,
        subLeaders: 0,
        crew: 0,
        additionalPersonnel: 0,
        stationCount: 0,
        oldestReportedAt: null,
      },
    });
    const sums = screen.getByRole("region", { name: "Summen" });
    expect(sums).toHaveTextContent(/Fahrzeuge: 2/);
    expect(sums).not.toHaveTextContent("Stellen");
  });

  it("changes the status with a click", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("button", {
        name: "Status 2 – Einsatzbereit auf Wache, ändern",
      }),
    );
    await userEvent.click(
      screen.getByRole("menuitem", { name: "4 – Am Einsatzort" }),
    );
    expect(props.onSetStatus).toHaveBeenCalledWith("ov1", 4);
  });

  it("notes a Sprechwunsch beside the status and acknowledges it", async () => {
    const props = setup({
      vehicles: [{ ...RTW, speechRequest: 0 }, KTW],
    });
    expect(
      within(row("RK 83/1")).getByText("Priorisierter Sprechwunsch"),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", {
        name: "Sprechwunsch von RK 83/1 quittieren",
      }),
    );
    expect(props.onAcknowledgeSpeech).toHaveBeenCalledWith("ov1");

    await userEvent.click(
      screen.getByRole("button", {
        name: "Status 3 – Einsatz übernommen, ändern",
      }),
    );
    await userEvent.click(
      screen.getByRole("menuitem", { name: "5 – Sprechwunsch" }),
    );
    expect(props.onRequestSpeech).toHaveBeenCalledWith("ov2", 5);
  });

  it("changes the Besatzung", async () => {
    const props = setup();
    await openActions("RK 83/1");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Besatzung ändern" }),
    );
    const form = screen.getByRole("form", { name: "Besatzung von RK 83/1" });
    const leaders = within(form).getByLabelText("F");
    await userEvent.clear(leaders);
    await userEvent.type(leaders, "1");
    await userEvent.click(
      within(form).getByRole("button", { name: "Speichern" }),
    );
    expect(props.onSetCrew).toHaveBeenCalledWith("ov1", {
      leaders: 1,
      subLeaders: 1,
      crew: 2,
    });
  });

  it("marks an emptied Besatzung field invalid instead of saving 0", async () => {
    const props = setup();
    await openActions("RK 83/1");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Besatzung ändern" }),
    );
    const form = screen.getByRole("form", { name: "Besatzung von RK 83/1" });
    await userEvent.clear(within(form).getByLabelText("UF"));
    await userEvent.click(
      within(form).getByRole("button", { name: "Speichern" }),
    );

    expect(props.onSetCrew).not.toHaveBeenCalled();
    expect(within(form).getByLabelText("UF")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(
      within(form).getByText("Bitte eine Zahl von 0 bis 99."),
    ).toBeVisible();
  });

  it("deploys a vehicle of the Stammdaten", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("button", { name: "Fahrzeug einsetzen" }),
    );
    await userEvent.click(screen.getByRole("combobox", { name: "Fahrzeug" }));
    await userEvent.click(screen.getByRole("option", { name: /RK 86\/1/ }));
    await userEvent.click(screen.getByRole("button", { name: "Einsetzen" }));
    expect(props.onDeploy).toHaveBeenCalledWith("v9");
  });

  it("deploys a Fremdfahrzeug entered in a dialog", async () => {
    const onDeploy = ok();
    setup({
      foreign: {
        vehicleTypes: ["RTW"],
        organizationalUnitNames: [],
        onDeploy,
      },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Fremdfahrzeug einsetzen" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Fremdfahrzeug einsetzen",
    });
    await userEvent.type(
      within(dialog).getByLabelText("Funkrufname"),
      "Florian Remseck 1/83-1",
    );
    await userEvent.type(
      within(dialog).getByRole("combobox", { name: "Fahrzeugart" }),
      "HLF",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Einsetzen" }),
    );
    expect(onDeploy).toHaveBeenCalledWith(
      expect.objectContaining({
        callSign: "Florian Remseck 1/83-1",
        vehicleType: "HLF",
      }),
    );
  });

  it("names the Fremdfahrzeug button of an Einzeleinsatz", () => {
    setup({
      singleIncident: true,
      foreign: {
        vehicleTypes: [],
        organizationalUnitNames: [],
        onDeploy: ok(),
      },
    });
    expect(
      screen.getByRole("button", { name: "Fremdfahrzeug hinzufügen" }),
    ).toBeVisible();
  });

  it("marks a Fremdfahrzeug", () => {
    setup({ vehicles: [{ ...RTW, callSign: "Akkon 1", foreign: true }, KTW] });
    expect(within(row("Akkon 1")).getByText("Fremd")).toBeVisible();
    expect(within(row("RK 85/1")).queryByText("Fremd")).toBeNull();
  });

  it("shows a vehicle deployed in another open Rahmeneinsatz, but does not offer it", async () => {
    setup();
    await userEvent.click(
      screen.getByRole("button", { name: "Fahrzeug einsetzen" }),
    );
    await userEvent.click(screen.getByRole("combobox", { name: "Fahrzeug" }));
    await userEvent.click(
      screen.getByRole("option", {
        name: "RK 87/1 · KTW · eingesetzt in Marathon",
      }),
    );
    expect(screen.getByRole("button", { name: "Einsetzen" })).toBeDisabled();
  });

  it("offers a vehicle deployed elsewhere when it is not blocked here, as in a Vorbereitung", async () => {
    const props = setup({
      deployable: [
        {
          id: "v10",
          callSign: "RK 87/1",
          vehicleType: "KTW",
          organizationalUnitName: null,
          deployedIn: ["Marathon"],
          blocked: false,
        },
      ],
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Fahrzeug einsetzen" }),
    );
    await userEvent.click(screen.getByRole("combobox", { name: "Fahrzeug" }));
    await userEvent.click(
      screen.getByRole("option", {
        name: "RK 87/1 · KTW · eingesetzt in Marathon",
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Einsetzen" }));
    expect(props.onDeploy).toHaveBeenCalledWith("v10");
  });

  it("releases a vehicle after asking", async () => {
    const props = setup();
    await openActions("RK 83/1");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Herauslösen …" }),
    );
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Herauslösen",
      }),
    );
    expect(props.onRelease).toHaveBeenCalledWith("ov1");
  });

  it("links a Kartenzeichen, creates one, and unlinks one", async () => {
    const props = setup();
    await openActions("RK 83/1");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Mit Kartenzeichen verknüpfen" }),
    );
    await userEvent.click(
      screen.getByRole("combobox", { name: "Kartenzeichen" }),
    );
    // Das schon mit RK 85/1 verknüpfte steht nicht zur Wahl.
    expect(screen.queryByRole("option", { name: "85-1" })).toBeNull();
    await userEvent.click(screen.getByRole("option", { name: "Zugtrupp" }));
    await userEvent.click(screen.getByRole("button", { name: "Verknüpfen" }));
    expect(props.onLinkSymbol).toHaveBeenCalledWith("ov1", "s2");

    await openActions("RK 83/1");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Kartenzeichen anlegen" }),
    );
    expect(props.onCreateSymbol).toHaveBeenCalledWith("ov1");

    await openActions("RK 85/1");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Verknüpfung lösen" }),
    );
    expect(props.onLinkSymbol).toHaveBeenCalledWith("ov2", null);
  });

  it("offers a linked vehicle only to unlink, never a second Kartenzeichen", async () => {
    setup();
    await openActions("RK 85/1");
    expect(
      screen.queryByRole("menuitem", { name: "Kartenzeichen anlegen" }),
    ).toBeNull();
    expect(
      screen.queryByRole("menuitem", { name: "Mit Kartenzeichen verknüpfen" }),
    ).toBeNull();
    expect(
      screen.getByRole("menuitem", { name: "Verknüpfung lösen" }),
    ).toBeVisible();
  });

  it("names the Einsatz of an assigned vehicle", () => {
    setup({ vehicles: [{ ...RTW, incidentId: "i2" }, KTW] });
    expect(within(row("RK 83/1")).getByText("E 2")).toBeInTheDocument();
    expect(within(row("RK 85/1")).queryByText(/^E \d/)).toBeNull();
  });

  it("names the Abschnitt beside the Einsatz", () => {
    setup({
      vehicles: [{ ...RTW, incidentId: "i1" }],
      incidents: [
        { id: "i1", number: 3, title: "Läufer", sectionName: "Nord" },
      ],
    });
    expect(within(row("RK 83/1")).getByText(/^E 3 ·/)).toHaveTextContent(
      "E 3 · Nord",
    );
    // Der Name bleibt, wie er heißt, auch im sonst großgeschriebenen Badge.
    expect(within(row("RK 83/1")).getByText("Nord")).toHaveStyle({
      textTransform: "none",
    });
  });

  it("assigns a vehicle to an open Einsatz and returns it to the pool", async () => {
    const props = setup({ vehicles: [RTW, { ...KTW, incidentId: "i1" }] });

    await openActions("RK 83/1");
    expect(
      screen.queryByRole("menuitem", { name: "Zurück in den Pool" }),
    ).toBeNull();
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Einsatz zuweisen …" }),
    );
    await userEvent.click(
      within(row("RK 83/1")).getByRole("combobox", { name: "Einsatz" }),
    );
    await userEvent.click(
      screen.getByRole("option", { name: "E 2 Kreislauf" }),
    );
    await userEvent.click(
      within(row("RK 83/1")).getByRole("button", { name: "Zuweisen" }),
    );
    expect(props.onAssignIncident).toHaveBeenCalledWith("ov1", "i2");

    await openActions("RK 85/1");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Zurück in den Pool" }),
    );
    expect(props.onReturnToPool).toHaveBeenCalledWith("ov2");
  });

  it("filters by status", async () => {
    setup();
    await userEvent.click(
      screen.getByRole("combobox", { name: "Status filtern" }),
    );
    await userEvent.click(
      screen.getByRole("option", { name: "3 – Einsatz übernommen" }),
    );
    expect(screen.queryByRole("listitem", { name: "RK 83/1" })).toBeNull();
    expect(row("RK 85/1")).toBeVisible();
  });

  it("falls back to all vehicles once no vehicle has the filtered status any more", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("combobox", { name: "Status filtern" }),
    );
    await userEvent.click(
      screen.getByRole("option", { name: "3 – Einsatz übernommen" }),
    );

    rerenderPanel({ ...props, vehicles: [RTW, { ...KTW, status: 4 }] });

    expect(row("RK 83/1")).toBeVisible();
    expect(row("RK 85/1")).toBeVisible();
    expect(
      screen.getByRole("combobox", { name: "Status filtern" }),
    ).toHaveValue("");
  });

  it("offers deploying and releasing only to Führung and Admin", async () => {
    setup({ canLead: false, deployable: null });
    expect(
      screen.queryByRole("button", { name: "Fahrzeug einsetzen" }),
    ).toBeNull();
    await openActions("RK 83/1");
    expect(
      screen.queryByRole("menuitem", { name: "Herauslösen …" }),
    ).toBeNull();
    expect(
      screen.getByRole("menuitem", { name: "Besatzung ändern" }),
    ).toBeVisible();
  });

  it("changes nothing in a closed Rahmeneinsatz", () => {
    setup({ readOnly: true });
    expect(
      screen.queryByRole("button", { name: "Fahrzeug einsetzen" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: /Status 2 – Einsatzbereit auf Wache, ändern/,
      }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Aktionen für RK 83/1" }),
    ).toBeNull();
    expect(within(row("RK 83/1")).getByText("2")).toBeVisible();
  });

  it("shows the error of a failed action", async () => {
    setup({
      onSetStatus: vi.fn(async () => ({
        error: "Der Rahmeneinsatz ist abgeschlossen.",
      })),
    });
    await userEvent.click(
      screen.getByRole("button", {
        name: "Status 2 – Einsatzbereit auf Wache, ändern",
      }),
    );
    await userEvent.click(
      screen.getByRole("menuitem", { name: "1 – Einsatzbereit über Funk" }),
    );
    expect(
      await screen.findByText("Der Rahmeneinsatz ist abgeschlossen."),
    ).toBeVisible();
  });

  it("names the next step when no vehicle is deployed yet", () => {
    setup({ vehicles: [] });
    expect(
      screen.getByText(
        "Noch kein Fahrzeug eingesetzt. Mit „Fahrzeug einsetzen“ eines aus den Stammdaten einsetzen.",
      ),
    ).toBeVisible();
  });

  it("names the Fremdfahrzeug button in the hint when it is offered", () => {
    setup({
      vehicles: [],
      foreign: {
        vehicleTypes: [],
        organizationalUnitNames: [],
        onDeploy: ok(),
      },
    });
    expect(
      screen.getByText(
        "Noch kein Fahrzeug eingesetzt. Mit „Fahrzeug einsetzen“ eines aus den Stammdaten einsetzen, mit „Fremdfahrzeug einsetzen“ eines anderer Einheiten nur für diesen Einsatz.",
      ),
    ).toBeVisible();
  });

  it("names the button of a Einzeleinsatz in the hint", () => {
    setup({ vehicles: [], singleIncident: true });
    expect(
      screen.getByText(
        "Noch kein Fahrzeug eingesetzt. Mit „Fahrzeug hinzufügen“ eines aus den Stammdaten einsetzen.",
      ),
    ).toBeVisible();
  });

  it("only says so when the user cannot deploy a vehicle", () => {
    setup({ vehicles: [], canLead: false });
    expect(screen.getByText("Noch kein Fahrzeug eingesetzt.")).toBeVisible();
  });
});

describe("VehiclePanel als Fahrzeugdisposition (Raster)", () => {
  const NEF: VehicleView = {
    ...RTW,
    id: "ov3",
    callSign: "RK 86/1",
    vehicleType: "NEF",
    incidentId: "i2",
  };
  const vehicles = [RTW, { ...KTW, incidentId: "i1" }, NEF];
  const current = { id: "i1", number: 1, title: "Verletzter Läufer" };
  const section = (name: string) => screen.getByRole("region", { name });
  const drag = async (callSign: string, to: string) => {
    const transfer = dataTransfer();
    fireEvent.dragStart(row(callSign), { dataTransfer: transfer });
    fireEvent.dragEnter(section(to), { dataTransfer: transfer });
    fireEvent.dragOver(section(to), { dataTransfer: transfer });
    fireEvent.drop(section(to), { dataTransfer: transfer });
    // Die Aktion läuft weiter; abwarten, bis sie fertig ist.
    await waitFor(() =>
      expect(within(section(to)).queryAllByRole("alert")).toEqual([]),
    );
  };

  it("splits the vehicles into the chosen Einsatz and the Rahmeneinsatz, the pool first", () => {
    setup({ vehicles, dispatch: { incident: current } });

    expect(section("Aktueller Einsatz")).toHaveTextContent(
      "Aktueller Einsatz: E 1 Verletzter Läufer",
    );
    expect(
      within(section("Aktueller Einsatz"))
        .getAllByRole("listitem")
        .map((li) => li.getAttribute("aria-label")),
    ).toEqual(["RK 85/1"]);
    expect(
      within(section("Rahmeneinsatz"))
        .getAllByRole("listitem")
        .map((li) => li.getAttribute("aria-label")),
    ).toEqual(["RK 83/1", "RK 86/1"]);
    expect(row("RK 86/1")).toHaveAttribute("data-elsewhere");
    expect(row("RK 83/1")).not.toHaveAttribute("data-elsewhere");
  });

  it("asks to choose an Einsatz while none is chosen and lists everything below", () => {
    setup({ vehicles, dispatch: { incident: null } });

    expect(
      within(section("Aktueller Einsatz")).getByText(
        "Einsatz in der Einsatzleiste wählen.",
      ),
    ).toBeVisible();
    expect(
      within(section("Rahmeneinsatz")).getAllByRole("listitem"),
    ).toHaveLength(3);
  });

  it("assigns a vehicle from the pool dropped onto the chosen Einsatz", async () => {
    const props = setup({ vehicles, dispatch: { incident: current } });

    await drag("RK 83/1", "Aktueller Einsatz");

    expect(props.onAssignIncident).toHaveBeenCalledWith("ov1", "i1");
  });

  it("dispatches a vehicle of another Einsatz anew when dropped onto the chosen one", async () => {
    const props = setup({ vehicles, dispatch: { incident: current } });

    await drag("RK 86/1", "Aktueller Einsatz");

    expect(props.onAssignIncident).toHaveBeenCalledWith("ov3", "i1");
  });

  it("returns a vehicle of the chosen Einsatz to the pool when dropped onto the Rahmeneinsatz", async () => {
    const props = setup({ vehicles, dispatch: { incident: current } });

    await drag("RK 85/1", "Rahmeneinsatz");

    expect(props.onReturnToPool).toHaveBeenCalledWith("ov2");
  });

  it("changes nothing when a vehicle is dropped where it already is", async () => {
    const props = setup({ vehicles, dispatch: { incident: current } });

    await drag("RK 85/1", "Aktueller Einsatz");
    await drag("RK 83/1", "Rahmeneinsatz");

    expect(props.onAssignIncident).not.toHaveBeenCalled();
    expect(props.onReturnToPool).not.toHaveBeenCalled();
  });

  it("offers no dragging once the Rahmeneinsatz is closed", () => {
    setup({ vehicles, readOnly: true, dispatch: { incident: current } });

    expect(row("RK 83/1")).not.toHaveAttribute("draggable");
  });

  it("keeps the click way: assigning from the menu", async () => {
    const props = setup({ vehicles, dispatch: { incident: current } });

    await openActions("RK 83/1");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Einsatz zuweisen …" }),
    );

    expect(
      within(row("RK 83/1")).getByRole("combobox", { name: "Einsatz" }),
    ).toBeVisible();
    expect(props.onAssignIncident).not.toHaveBeenCalled();
  });
});

describe("VehiclePanel with a Bereitstellungsraum", () => {
  it("marks a vehicle that stands in a Bereitstellungsraum", () => {
    setup({ vehicles: [{ ...RTW, stagingRoomName: "BR Nord" }, KTW] });

    expect(within(row("RK 83/1")).getByText("im BR Nord")).toBeVisible();
    expect(within(row("RK 85/1")).queryByText(/^im /)).toBeNull();
  });
});
