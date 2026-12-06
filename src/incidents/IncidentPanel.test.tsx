import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { entry } from "@/journal/JournalEntry.fixtures";
import { dataTransfer } from "@/test/data-transfer";
import { fireEvent, render, screen, waitFor, within } from "@/test/render";
import {
  changedSinceOpened,
  IncidentList,
  IncidentPanel,
  type IncidentPanelProps,
  type IncidentVehicleView,
  type IncidentView,
} from "./IncidentPanel";

const incident = (over: Partial<IncidentView> = {}): IncidentView => ({
  id: "i1",
  number: 1,
  title: "Verletzter Läufer km 23",
  keyword: "RD 1",
  address: "Hauptstraße 23",
  mapSymbolId: "s1",
  sectionId: null,
  reporter: "Posten 5",
  reportedAt: "2026-11-29T13:05:00.000Z",
  openedAt: "2026-11-29T13:06:00.000Z",
  closedAt: null,
  closed: false,
  entries: [],
  ...over,
});

const vehicle = (
  over: Partial<IncidentVehicleView> = {},
): IncidentVehicleView => ({
  id: "v1",
  callSign: "RK 83/1",
  vehicleType: "RTW",
  organizationalUnitName: null,
  crew: { leaders: 0, subLeaders: 1, crew: 2 },
  status: 3,
  statusChangedAt: "2026-11-29T13:10:00.000Z",
  speechRequest: null,
  mapSymbolId: null,
  incidentId: "i1",
  ...over,
});

function props(over: Partial<IncidentPanelProps> = {}): IncidentPanelProps {
  return {
    incidents: [incident()],
    vehicles: [vehicle()],
    siteOptions: [{ id: "s1", label: "E 1" }],
    sections: [],
    correspondents: [],
    canLead: true,
    readOnly: false,
    showClosed: false,
    onShowClosedChange: vi.fn(),
    selectedId: null,
    onSelect: vi.fn(),
    onCreate: vi.fn(async () => ({})),
    onCreateSection: vi.fn(async () => ({})),
    onRenameSection: vi.fn(async () => ({})),
    onUpdate: vi.fn(async () => ({})),
    onClose: vi.fn(async () => ({})),
    onReopen: vi.fn(async () => ({})),
    onAssign: vi.fn(async () => ({})),
    onReturnToPool: vi.fn(async () => ({})),
    onSetStatus: vi.fn(async () => ({})),
    onRequestSpeech: vi.fn(async () => ({})),
    onAddEntry: vi.fn(async () => ({})),
    onCorrectEntry: vi.fn(async () => ({})),
    onAnnulEntry: vi.fn(async () => ({})),
    ...over,
  };
}

/** Mit eigener Auswahl, wie die Lageansicht sie hält. */
function Selecting(p: IncidentPanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(p.selectedId);
  return (
    <IncidentPanel {...p} selectedId={selectedId} onSelect={setSelectedId} />
  );
}

const detail = () => screen.getByRole("region", { name: /^E 1 / });

/** Die Einsätze einer Liste, wie sie dort stehen („E 3 Sturz“). */
const rows = (container: HTMLElement = document.body) =>
  within(container)
    .getAllByRole("button", { name: /^E \d/ })
    .map((b) => b.getAttribute("aria-label"));

describe("IncidentPanel", () => {
  it("offers Abschnitte but no Neuer Einsatz when Einsätze cannot be created yet", () => {
    render(<IncidentPanel {...props({ incidents: [], canCreate: false })} />);
    expect(
      screen.getByRole("button", { name: "Abschnitte …" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Neuer Einsatz" })).toBeNull();
    expect(
      screen.getByText(
        "Einsätze lassen sich erst nach „Dienst eröffnen“ anlegen.",
      ),
    ).toBeInTheDocument();
  });

  it("names the next step when there is no Einsatz yet", () => {
    render(<IncidentPanel {...props({ incidents: [] })} />);
    expect(
      screen.getByText(
        "Noch kein Einsatz. Mit „Neuer Einsatz“ den ersten anlegen.",
      ),
    ).toBeVisible();
  });

  it("only says so when no Einsatz can be created", () => {
    render(<IncidentPanel {...props({ incidents: [], readOnly: true })} />);
    expect(screen.getByText("Noch kein Einsatz.")).toBeVisible();
  });

  it("lists the open Einsätze with their vehicles and status, the closed ones only on request", async () => {
    const p = props({
      incidents: [
        incident(),
        incident({ id: "i2", number: 2, title: "Kreislauf", closed: true }),
      ],
    });
    const { rerender } = render(<IncidentPanel {...p} />);

    const row = screen.getByRole("button", {
      name: "E 1 Verletzter Läufer km 23",
    });
    expect(within(row).getByText("RK 83/1")).toBeInTheDocument();
    expect(within(row).getByText("3")).toBeInTheDocument();
    expect(
      within(row).getByText(/RD 1 · Hauptstraße 23 · seit/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /E 2/ })).toBeNull();

    await userEvent.click(
      screen.getByRole("switch", { name: "Abgeschlossene zeigen" }),
    );
    expect(p.onShowClosedChange).toHaveBeenCalledWith(true);
    rerender(<IncidentPanel {...p} showClosed />);
    expect(
      screen.getByRole("button", { name: "E 2 Kreislauf" }),
    ).toBeInTheDocument();
  });

  it("shows the open patients at their Einsatz and those without one below, linked to the Patientenprotokolle", () => {
    render(
      <IncidentPanel
        {...props({
          patients: [
            {
              number: 3,
              incidentId: "i1",
              holder: "Helfer 1 (RK 83/1)",
              createdAt: "2026-11-29T13:20:00.000Z",
            },
            {
              number: 4,
              incidentId: null,
              holder: "Helfer 2 (RTW 2)",
              createdAt: "2026-11-29T13:25:00.000Z",
            },
          ],
          patientsUrl: "/rahmeneinsaetze/r1/patienten",
        })}
      />,
    );

    const row = screen.getByRole("button", {
      name: "E 1 Verletzter Läufer km 23",
    });
    expect(within(row).getByText("P 3")).toBeInTheDocument();
    const without = screen.getByRole("region", {
      name: "Patienten ohne Einsatz",
    });
    expect(
      within(without).getByText("Patienten ohne Einsatz (1)"),
    ).toBeVisible();
    const link = within(without).getByRole("link");
    expect(link).toHaveAttribute("href", "/rahmeneinsaetze/r1/patienten/4");
    expect(link).toHaveTextContent("P 4Helfer 2 (RTW 2)seit 14:25");
  });

  it("shows no group of patients without Einsatz when there is none", () => {
    render(<IncidentPanel {...props({ patients: [] })} />);
    expect(
      screen.queryByRole("region", { name: "Patienten ohne Einsatz" }),
    ).toBeNull();
  });

  it("lists unerledigte, then laufende, then abgeschlossene Einsätze, each colored like its Stecknadel", () => {
    render(
      <IncidentPanel
        {...props({
          showClosed: true,
          incidents: [
            incident(),
            incident({ id: "i2", number: 2, title: "Kreislauf" }),
            incident({ id: "i3", number: 3, title: "Sturz", closed: true }),
            incident({ id: "i4", number: 4, title: "Wespenstich" }),
          ],
        })}
      />,
    );

    const groups = screen.getAllByRole("region");
    expect(groups.map((g) => g.getAttribute("aria-label"))).toEqual([
      "Unerledigt",
      "Laufend",
      "Abgeschlossen",
    ]);
    expect(within(groups[0]).getByText("Unerledigt (2)")).toBeInTheDocument();
    expect(rows(groups[0])).toEqual(["E 2 Kreislauf", "E 4 Wespenstich"]);
    expect(rows(groups[1])).toEqual(["E 1 Verletzter Läufer km 23"]);
    expect(rows(groups[2])).toEqual(["E 3 Sturz"]);
    for (const [group, state, color] of [
      [groups[0], "unerledigt", "#a51d1d"],
      [groups[1], "laufend", "#1b2f7a"],
      [groups[2], "abgeschlossen", "#5c636a"],
    ] as const) {
      const badge = within(group).getAllByTitle(state)[0];
      expect(badge.getAttribute("style")).toContain(`--badge-bg: ${color}`);
    }
  });

  it("opens an Einsatz with its details, vehicles and ETB, and goes back", async () => {
    render(
      <Selecting
        {...props({
          incidents: [incident({ entries: [entry({ text: "Gestürzt" })] })],
        })}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: /E 1 Verletzter/ }),
    );

    const d = within(detail());
    expect(d.getByText("Posten 5")).toBeInTheDocument();
    expect(d.getByText("Hauptstraße 23")).toBeInTheDocument();
    expect(d.getByText("E 1", { selector: "dd" })).toBeInTheDocument();
    expect(
      within(d.getByRole("region", { name: "Fahrzeuge" })).getByText("RK 83/1"),
    ).toBeInTheDocument();
    expect(d.getByText("Gestürzt")).toBeInTheDocument();
    expect(d.getByLabelText("Neuer Eintrag")).toBeInTheDocument();

    await userEvent.click(
      d.getByRole("button", { name: "Zurück zu den Einsätzen" }),
    );
    expect(screen.queryByRole("region", { name: /^E 1 / })).toBeNull();
  });

  it("assigns a vehicle from the pool or from another Einsatz, and returns one to the pool", async () => {
    const p = props({
      incidents: [
        incident(),
        incident({ id: "i2", number: 2, title: "Kreislauf" }),
      ],
      vehicles: [
        vehicle(),
        vehicle({ id: "v2", callSign: "RK 85/1", status: 2, incidentId: null }),
        vehicle({ id: "v3", callSign: "RK 86/1", status: 4, incidentId: "i2" }),
      ],
      selectedId: "i1",
    });
    render(<IncidentPanel {...p} />);

    await userEvent.click(
      within(detail()).getByRole("combobox", { name: "Fahrzeug zuweisen" }),
    );
    expect(
      screen.getByRole("option", { name: "RK 85/1 (Status 2)" }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("option", { name: "RK 86/1 (Status 4, E 2)" }),
    );
    expect(p.onAssign).toHaveBeenCalledWith("v3", "i1");

    await userEvent.click(
      screen.getByRole("button", { name: "RK 83/1 zurück in den Pool" }),
    );
    expect(p.onReturnToPool).toHaveBeenCalledWith("v1");
  });

  it("changes the status of an assigned vehicle", async () => {
    const p = props({ selectedId: "i1" });
    render(<IncidentPanel {...p} />);

    await userEvent.click(
      within(detail()).getByRole("button", {
        name: "Status 3 – Einsatz übernommen, ändern",
      }),
    );
    await userEvent.click(
      screen.getByRole("menuitem", { name: "4 – Am Einsatzort" }),
    );

    expect(p.onSetStatus).toHaveBeenCalledWith("v1", 4);
  });

  it("closes an Einsatz after a confirmation naming the vehicles that return to the pool", async () => {
    const p = props({ selectedId: "i1" });
    render(<IncidentPanel {...p} />);

    await userEvent.click(
      screen.getByRole("button", { name: "Abschließen …" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "E 1 abschließen",
    });
    expect(dialog).toHaveTextContent("RK 83/1 kehrt in den Pool zurück.");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abschließen" }),
    );

    expect(p.onClose).toHaveBeenCalledWith("i1", null);
    expect(
      within(dialog).queryByLabelText("Wie endet der Einsatz?"),
    ).toBeNull();
  });

  it("closes an Einsatz with „an UHS übergeben“ when there is a UHS", async () => {
    const p = props({
      selectedId: "i1",
      uhs: [
        { id: "uhs-1", name: "UHS 1" },
        { id: "uhs-2", name: "UHS 2" },
      ],
    });
    render(<IncidentPanel {...p} />);

    await userEvent.click(
      screen.getByRole("button", { name: "Abschließen …" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "E 1 abschließen",
    });
    await userEvent.selectOptions(
      within(dialog).getByLabelText("Wie endet der Einsatz?"),
      "uhs-2",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "An UHS 2 übergeben" }),
    );

    expect(p.onClose).toHaveBeenCalledWith("i1", "uhs-2");
  });

  it("lets only Führung and Admin reopen a closed Einsatz, whose ETB is read only", async () => {
    const closed = incident({
      closed: true,
      closedAt: "2026-11-29T14:00:00.000Z",
    });
    const p = props({
      incidents: [closed],
      vehicles: [],
      showClosed: true,
      selectedId: "i1",
    });
    const { rerender } = render(<IncidentPanel {...p} />);

    expect(screen.queryByRole("button", { name: "Abschließen …" })).toBeNull();
    expect(screen.queryByLabelText("Neuer Eintrag")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Wieder öffnen" }),
    );
    expect(p.onReopen).toHaveBeenCalledWith("i1");

    rerender(<IncidentPanel {...p} canLead={false} />);
    expect(screen.queryByRole("button", { name: "Wieder öffnen" })).toBeNull();
  });

  it("opens a new Einsatz from a form and closes it on success", async () => {
    const p = props();
    render(<IncidentPanel {...p} />);

    await userEvent.click(
      screen.getByRole("button", { name: "Neuer Einsatz" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Neuer Einsatz" });
    await userEvent.type(
      within(dialog).getByLabelText(/Bezeichnung/),
      "Kreislauf km 30",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Einsatz eröffnen" }),
    );

    expect(p.onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Kreislauf km 30", site: "none" }),
    );
    await vi.waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Neuer Einsatz" }),
      ).toBeNull(),
    );
  });

  it("opens „Neuer Einsatz“ at a given point and reports when it is done", async () => {
    const onNewIncidentAtDone = vi.fn();
    const p = props({
      newIncidentAt: { lat: 53.55108, lng: 9.99368 },
      onNewIncidentAtDone,
    });
    render(<IncidentPanel {...p} />);

    const dialog = await screen.findByRole("dialog", { name: "Neuer Einsatz" });
    expect(within(dialog).getByLabelText("Ort")).toHaveValue(
      "53.55108, 9.99368",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abbrechen" }),
    );
    expect(onNewIncidentAtDone).toHaveBeenCalled();
  });

  it("opens „Neuer Einsatz“ empty again after a given point", async () => {
    const p = props({ newIncidentAt: { lat: 53.55108, lng: 9.99368 } });
    const { rerender } = render(<IncidentPanel {...p} />);
    const dialog = await screen.findByRole("dialog", { name: "Neuer Einsatz" });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abbrechen" }),
    );
    rerender(<IncidentPanel {...p} newIncidentAt={null} />);
    await vi.waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Neuer Einsatz" }),
      ).toBeNull(),
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Neuer Einsatz" }),
    );

    const again = await screen.findByRole("dialog", { name: "Neuer Einsatz" });
    expect(within(again).getByLabelText("Ort")).toHaveValue("");
  });

  it("edits an Einsatz", async () => {
    const p = props({ selectedId: "i1" });
    render(<IncidentPanel {...p} />);

    await userEvent.click(screen.getByRole("button", { name: "Bearbeiten" }));
    const dialog = await screen.findByRole("dialog", {
      name: "E 1 bearbeiten",
    });
    await userEvent.clear(within(dialog).getByLabelText("Stichwort"));
    await userEvent.type(within(dialog).getByLabelText("Stichwort"), "RD 2");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Speichern" }),
    );

    expect(p.onUpdate).toHaveBeenCalledWith("i1", { keyword: "RD 2" });
  });

  it("says in the open form what someone else changed meanwhile", async () => {
    const p = props({ selectedId: "i1" });
    const { rerender } = render(<IncidentPanel {...p} />);
    await userEvent.click(screen.getByRole("button", { name: "Bearbeiten" }));
    const dialog = await screen.findByRole("dialog", {
      name: "E 1 bearbeiten",
    });
    expect(within(dialog).queryByText("Inzwischen geändert")).toBeNull();

    rerender(
      <IncidentPanel
        {...p}
        incidents={[incident({ title: "Läufer km 24", address: "Weg 1" })]}
      />,
    );

    const hint = await within(dialog).findByText(/hat jemand anderes/);
    expect(hint).toHaveTextContent("Bezeichnung, Ort geändert");
    expect(within(dialog).getByText("Inzwischen geändert")).toBeInTheDocument();
  });

  it("sends only what was changed in the form, keeping what others changed meanwhile", async () => {
    const sections = [{ id: "a1", name: "Nord" }];
    const p = props({ selectedId: "i1", sections });
    const { rerender } = render(<IncidentPanel {...p} />);

    await userEvent.click(screen.getByRole("button", { name: "Bearbeiten" }));
    const dialog = await screen.findByRole("dialog", {
      name: "E 1 bearbeiten",
    });
    // Ein anderer ändert inzwischen Bezeichnung, Abschnitt und Einsatzstelle.
    rerender(
      <IncidentPanel
        {...p}
        incidents={[
          incident({
            title: "Läufer km 24",
            sectionId: "a1",
            mapSymbolId: null,
          }),
        ]}
      />,
    );
    await userEvent.type(within(dialog).getByLabelText("Ort"), " Ecke Weg");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Speichern" }),
    );

    expect(p.onUpdate).toHaveBeenCalledWith("i1", {
      address: "Hauptstraße 23 Ecke Weg",
    });
  });

  it("sends the changed reporting time, Abschnitt and Einsatzstelle", async () => {
    const p = props({
      selectedId: "i1",
      sections: [{ id: "a1", name: "Nord" }],
    });
    render(<IncidentPanel {...p} />);

    await userEvent.click(screen.getByRole("button", { name: "Bearbeiten" }));
    const dialog = await screen.findByRole("dialog", {
      name: "E 1 bearbeiten",
    });
    await userEvent.click(
      within(dialog).getByRole("combobox", { name: "Abschnitt" }),
    );
    await userEvent.click(screen.getByRole("option", { name: "Nord" }));
    await userEvent.click(
      within(dialog).getByRole("combobox", {
        name: "Einsatzstelle auf der Karte",
      }),
    );
    await userEvent.click(screen.getByRole("option", { name: "Keine" }));
    await userEvent.clear(within(dialog).getByLabelText(/Gemeldet um/));
    await userEvent.type(within(dialog).getByLabelText(/Gemeldet um/), "00:01");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Speichern" }),
    );

    const [, values] = vi.mocked(p.onUpdate).mock.calls[0];
    expect(Object.keys(values).sort()).toEqual([
      "mapSymbolId",
      "reportedAt",
      "sectionId",
    ]);
    expect(values).toMatchObject({ sectionId: "a1", mapSymbolId: null });
  });

  it("puts the Einsatzstelle at the place found while editing, noting the Ort", async () => {
    const onLocate = vi.fn(async () => ({
      hit: {
        label: "///gefüllt.kleiner.nachmittag",
        lat: 53.55108,
        lng: 9.993684,
      },
      what3words: true as const,
      address: "Plan 1, 20095 Hamburg (///gefüllt.kleiner.nachmittag)",
    }));
    const p = props({ selectedId: "i1", onLocate });
    render(<IncidentPanel {...p} />);

    await userEvent.click(screen.getByRole("button", { name: "Bearbeiten" }));
    const dialog = await screen.findByRole("dialog", {
      name: "E 1 bearbeiten",
    });
    await userEvent.clear(within(dialog).getByLabelText("Ort"));
    await userEvent.type(
      within(dialog).getByLabelText("Ort"),
      "///gefüllt.kleiner.nachmittag",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Auf Karte suchen" }),
    );
    await within(dialog).findByText(
      "What3Words: ///gefüllt.kleiner.nachmittag",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Speichern" }),
    );

    expect(p.onUpdate).toHaveBeenCalledWith("i1", {
      address: "Plan 1, 20095 Hamburg (///gefüllt.kleiner.nachmittag)",
      sitePosition: { lat: 53.55108, lng: 9.993684 },
    });
  });

  it("sends nothing when nothing was changed and closes the form", async () => {
    const p = props({ selectedId: "i1" });
    render(<IncidentPanel {...p} />);

    await userEvent.click(screen.getByRole("button", { name: "Bearbeiten" }));
    const dialog = await screen.findByRole("dialog", {
      name: "E 1 bearbeiten",
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Speichern" }),
    );

    expect(p.onUpdate).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "E 1 bearbeiten" }),
      ).toBeNull(),
    );
  });

  describe("Abschnitte", () => {
    const SECTIONS = [
      { id: "a1", name: "Nord" },
      { id: "a2", name: "Süd" },
    ];
    const grouped = () =>
      props({
        sections: SECTIONS,
        incidents: [
          incident({ sectionId: "a2" }),
          incident({ id: "i2", number: 2, title: "Kreislauf" }),
          incident({ id: "i3", number: 3, title: "Sturz", sectionId: "a2" }),
        ],
      });
    it("names the Abschnitt of an Einsatz in its row", () => {
      render(<IncidentPanel {...grouped()} />);
      expect(
        within(
          screen.getByRole("button", { name: "E 1 Verletzter Läufer km 23" }),
        ).getByText(/^Süd · RD 1/),
      ).toBeInTheDocument();
    });

    it("groups the list by Abschnitt on request, „Ohne Abschnitt“ last, without empty groups", async () => {
      render(<IncidentPanel {...grouped()} />);

      await userEvent.click(
        screen.getByRole("switch", { name: "Nach Abschnitt gruppieren" }),
      );

      const groups = screen.getAllByRole("region", { name: /Abschnitt/ });
      expect(groups.map((g) => g.getAttribute("aria-label"))).toEqual([
        "Abschnitt Süd",
        "Ohne Abschnitt",
      ]);
      // Innerhalb eines Abschnitts unerledigt (E 3) vor laufend (E 1).
      expect(rows(groups[0])).toEqual([
        "E 3 Sturz",
        "E 1 Verletzter Läufer km 23",
      ]);
      expect(rows(groups[1])).toEqual(["E 2 Kreislauf"]);
      expect(within(groups[0]).queryByText(/^Süd ·/)).toBeNull();
    });

    it("filters the list by Abschnitt", async () => {
      render(<IncidentPanel {...grouped()} />);
      const filter = () =>
        screen.getByRole("combobox", { name: "Abschnitt zeigen" });

      expect(filter()).toHaveValue("Alle Abschnitte");
      await userEvent.click(filter());
      await userEvent.click(screen.getByRole("option", { name: "Süd" }));
      expect(rows()).toEqual(["E 3 Sturz", "E 1 Verletzter Läufer km 23"]);

      await userEvent.click(filter());
      await userEvent.click(
        screen.getByRole("option", { name: "Ohne Abschnitt" }),
      );
      expect(rows()).toEqual(["E 2 Kreislauf"]);

      await userEvent.click(filter());
      await userEvent.click(screen.getByRole("option", { name: "Nord" }));
      expect(
        screen.getByText("Kein Einsatz in diesem Abschnitt."),
      ).toBeVisible();
    });

    it("offers grouping and filter only once there are Abschnitte", () => {
      render(<IncidentPanel {...props()} />);
      expect(
        screen.queryByRole("switch", { name: "Nach Abschnitt gruppieren" }),
      ).toBeNull();
      expect(
        screen.queryByRole("combobox", { name: "Abschnitt zeigen" }),
      ).toBeNull();
    });

    it("shows the Abschnitt in the detail and changes it via Bearbeiten", async () => {
      const p = { ...grouped(), selectedId: "i1" };
      render(<IncidentPanel {...p} />);

      expect(
        within(detail()).getByText("Süd", { selector: "dd" }),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Bearbeiten" }));
      const dialog = await screen.findByRole("dialog", {
        name: "E 1 bearbeiten",
      });
      await userEvent.click(
        within(dialog).getByRole("combobox", { name: "Abschnitt" }),
      );
      await userEvent.click(screen.getByRole("option", { name: "Nord" }));
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Speichern" }),
      );

      expect(p.onUpdate).toHaveBeenCalledWith(
        "i1",
        expect.objectContaining({ sectionId: "a1" }),
      );
    });

    it("creates and renames Abschnitte", async () => {
      const p = grouped();
      render(<IncidentPanel {...p} />);

      await userEvent.click(
        screen.getByRole("button", { name: "Abschnitte …" }),
      );
      const dialog = await screen.findByRole("dialog", { name: "Abschnitte" });
      await userEvent.type(
        within(dialog).getByLabelText("Neuer Abschnitt"),
        "West",
      );
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Anlegen" }),
      );
      expect(p.onCreateSection).toHaveBeenCalledWith("West");

      await userEvent.type(
        within(dialog).getByLabelText("Name von Abschnitt Süd"),
        "west",
      );
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Süd speichern" }),
      );
      expect(p.onRenameSection).toHaveBeenCalledWith("a2", "Südwest");
    });
  });

  it("offers nothing to change in a closed Rahmeneinsatz", () => {
    render(<IncidentPanel {...props({ readOnly: true, selectedId: "i1" })} />);

    expect(screen.queryByRole("button", { name: "Abschnitte …" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Neuer Einsatz" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Bearbeiten" })).toBeNull();
    expect(
      screen.queryByRole("combobox", { name: "Fahrzeug zuweisen" }),
    ).toBeNull();
  });
});

describe("changedSinceOpened", () => {
  it("names the fields of the form that differ, in form order", () => {
    expect(
      changedSinceOpened(
        incident(),
        incident({ mapSymbolId: null, keyword: "RD 2", entries: [] }),
      ),
    ).toEqual(["Stichwort", "Einsatzstelle"]);
  });

  it("ignores what the form does not show, like new ETB entries", () => {
    expect(
      changedSinceOpened(incident(), incident({ closed: true, entries: [] })),
    ).toEqual([]);
  });

  describe("IncidentList", () => {
    it("lists the Einsätze by state without „Neuer Einsatz“ when nobody creates from it", () => {
      render(
        <IncidentList
          {...props({
            incidents: [
              incident(),
              incident({ id: "i2", number: 2, title: "Sturz" }),
            ],
          })}
          columns
        />,
      );

      expect(screen.getByRole("region", { name: "Laufend" })).toBeVisible();
      expect(screen.getByRole("region", { name: "Unerledigt" })).toBeVisible();
      expect(
        screen.queryByRole("button", { name: "Neuer Einsatz" }),
      ).toBeNull();
      expect(
        screen.getByRole("button", { name: "Abschnitte …" }),
      ).toBeInTheDocument();
    });

    it("offers „Neuer Einsatz“ when given somewhere to create", async () => {
      const onNew = vi.fn();
      render(<IncidentList {...props()} onNew={onNew} />);

      await userEvent.click(
        screen.getByRole("button", { name: "Neuer Einsatz" }),
      );

      expect(onNew).toHaveBeenCalled();
    });

    it("assigns a vehicle dropped onto an open Einsatz, but not onto a closed one", async () => {
      const onAssign = vi.fn(async () => ({}));
      render(
        <IncidentList
          {...props({
            incidents: [
              incident(),
              incident({ id: "i2", number: 2, title: "Sturz", closed: true }),
            ],
            vehicles: [vehicle({ incidentId: null })],
            onAssign,
            showClosed: true,
          })}
          columns
          acceptsVehicles
        />,
      );
      const dropOn = (name: RegExp) => {
        const target = screen.getByRole("button", { name }).closest("li");
        if (!target) throw new Error("keine Zeile");
        const transfer = dataTransfer();
        transfer.setData("application/x-einsatz-fahrzeug", "v1");
        fireEvent.dragOver(target, { dataTransfer: transfer });
        fireEvent.drop(target, { dataTransfer: transfer });
      };

      dropOn(/^E 2 /);
      dropOn(/^E 1 /);

      await waitFor(() => expect(onAssign).toHaveBeenCalledTimes(1));
      expect(onAssign).toHaveBeenCalledWith("v1", "i1");
    });
  });
});
