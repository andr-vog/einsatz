import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import { IncidentMask, type IncidentMaskProps } from "./IncidentMask";
import type { IncidentView } from "./IncidentPanel";

const incident = (over: Partial<IncidentView> = {}): IncidentView => ({
  id: "i1",
  number: 1,
  title: "Verletzter Läufer km 23",
  keyword: "RD 1",
  address: "Hauptstraße 23",
  mapSymbolId: null,
  sectionId: null,
  reporter: null,
  reportedAt: "2026-11-29T13:05:00.000Z",
  openedAt: "2026-11-29T13:06:00.000Z",
  closedAt: null,
  closed: false,
  entries: [],
  ...over,
});

function props(over: Partial<IncidentMaskProps> = {}): IncidentMaskProps {
  return {
    frameOperationName: "Stadtlauf 2026",
    status: "active",
    total: {
      leaders: 1,
      subLeaders: 2,
      crew: 9,
      additionalPersonnel: 0,
      stationCount: 2,
      oldestReportedAt: new Date("2026-11-29T12:00:00.000Z"),
    },
    incidents: [
      incident(),
      incident({ id: "i2", number: 2, title: "Sturz", closed: true }),
    ],
    vehicles: [],
    siteOptions: [],
    sections: [{ id: "a1", name: "Nord" }],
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
function Selecting(p: IncidentMaskProps) {
  const [selectedId, setSelectedId] = useState<string | null>(p.selectedId);
  return (
    <IncidentMask {...p} selectedId={selectedId} onSelect={setSelectedId} />
  );
}

describe("IncidentMask", () => {
  it("shows the Rahmeneinsatz with its Abschnitte, Gesamtstärke and Einsätze when no Einsatz is chosen", () => {
    render(<IncidentMask {...props()} />);

    const head = screen.getByRole("region", { name: "Rahmeneinsatz" });
    expect(within(head).getByText("Stadtlauf 2026")).toBeInTheDocument();
    expect(within(head).getByText("Nord")).toBeInTheDocument();
    expect(
      within(head).getByText("Gesamtstärke").parentElement,
    ).toHaveTextContent("Gesamtstärke1/2/9/12");
    expect(
      within(head).getByText("1 offen, 1 abgeschlossen"),
    ).toBeInTheDocument();
  });

  it("says so when no strength has been reported yet", () => {
    render(
      <IncidentMask
        {...props({
          total: {
            leaders: 0,
            subLeaders: 0,
            crew: 0,
            additionalPersonnel: 0,
            stationCount: 0,
            oldestReportedAt: null,
          },
        })}
      />,
    );

    expect(screen.getByText("noch keine Meldung")).toBeInTheDocument();
  });

  it("opens „Neuer Einsatz“ right in the mask, not as a dialog, and closes it after creating", async () => {
    const onCreate = vi.fn(async () => ({}));
    render(<IncidentMask {...props({ onCreate })} />);

    await userEvent.click(
      screen.getByRole("button", { name: "Neuer Einsatz" }),
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    const form = screen.getByRole("region", { name: "Neuer Einsatz" });
    await userEvent.type(within(form).getByLabelText(/Bezeichnung/), "Läufer");
    await userEvent.click(
      within(form).getByRole("button", { name: "Einsatz eröffnen" }),
    );

    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Läufer" }),
    );
    expect(screen.queryByRole("region", { name: "Neuer Einsatz" })).toBeNull();
    expect(
      screen.getByRole("region", { name: "Rahmeneinsatz" }),
    ).toBeInTheDocument();
  });

  it("fills in the point from „Einsatz hier anlegen“ and reports when the form closes", async () => {
    const onNewIncidentAtDone = vi.fn();
    render(
      <IncidentMask
        {...props({
          newIncidentAt: { lat: 0.01, lng: 0.02 },
          onNewIncidentAtDone,
        })}
      />,
    );

    const form = screen.getByRole("region", { name: "Neuer Einsatz" });
    expect(within(form).getByLabelText("Ort")).toHaveValue("0.01000, 0.02000");
    await userEvent.click(
      within(form).getByRole("button", { name: "Abbrechen" }),
    );

    expect(onNewIncidentAtDone).toHaveBeenCalled();
  });

  it("shows the chosen Einsatz with „Rahmeneinsatz“ back and „Neuer Einsatz“", async () => {
    render(<Selecting {...props({ selectedId: "i1" })} />);

    expect(
      screen.getByRole("region", { name: "E 1 Verletzter Läufer km 23" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Zurück zu den Einsätzen" }),
    ).toBeNull();

    await userEvent.click(
      screen.getByRole("button", { name: "Rahmeneinsatz" }),
    );

    expect(
      screen.getByRole("region", { name: "Rahmeneinsatz" }),
    ).toBeInTheDocument();
  });

  it("leaves the chosen Einsatz for the form on „Neuer Einsatz“", async () => {
    render(<Selecting {...props({ selectedId: "i1" })} />);

    await userEvent.click(
      screen.getByRole("button", { name: "Neuer Einsatz" }),
    );

    expect(
      screen.getByRole("region", { name: "Neuer Einsatz" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /^E 1 / })).toBeNull();
  });

  it("offers no „Neuer Einsatz“ while in Vorbereitung, and says why", () => {
    render(
      <IncidentMask {...props({ status: "planned", canCreate: false })} />,
    );

    expect(screen.queryByRole("button", { name: "Neuer Einsatz" })).toBeNull();
    expect(
      screen.getByText(
        "Einsätze lassen sich erst nach „Dienst eröffnen“ anlegen.",
      ),
    ).toBeInTheDocument();
  });

  it("offers no „Neuer Einsatz“ once the Rahmeneinsatz is closed", () => {
    render(<IncidentMask {...props({ status: "closed", readOnly: true })} />);

    expect(screen.queryByRole("button", { name: "Neuer Einsatz" })).toBeNull();
  });

  it("leaves the vehicles of the chosen Einsatz to the Fahrzeugdisposition beside it", () => {
    render(<IncidentMask {...props({ selectedId: "i1" })} />);

    expect(screen.queryByRole("region", { name: "Fahrzeuge" })).toBeNull();
    expect(screen.queryByText("Fahrzeug zuweisen")).toBeNull();
  });
});
