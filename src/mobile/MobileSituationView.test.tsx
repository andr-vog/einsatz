import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { fakeMapAdapterFactory } from "@/map/adapter.fixtures";
import type { MobileSituation } from "@/server/mobile/mobile-view";
import { render, screen, within } from "@/test/render";
import {
  MobileSituationView,
  type MobileSituationViewProps,
} from "./MobileSituationView";

const SITUATION: MobileSituation = {
  incidents: [
    {
      number: 3,
      title: "Läufer km 3",
      keyword: "RD 1",
      address: "Marktplatz 1",
      sectionName: "Start/Ziel",
      callSigns: ["RK 83/1"],
      openedAt: new Date("2026-10-01T08:05:00Z"),
    },
    {
      number: 4,
      title: "Kreislauf",
      keyword: null,
      address: null,
      sectionName: null,
      callSigns: [],
      openedAt: new Date("2026-10-01T08:10:00Z"),
    },
  ],
  vehicles: {
    byStatus: [
      { status: 2, vehicles: 1 },
      { status: 3, vehicles: 2 },
    ],
    total: { vehicles: 3, crew: { leaders: 0, subLeaders: 2, crew: 5 } },
  },
  strength: {
    leaders: 1,
    subLeaders: 2,
    crew: 6,
    additionalPersonnel: 1,
    stationCount: 1,
    oldestReportedAt: new Date(),
  },
};

function renderView(over: Partial<MobileSituationViewProps> = {}) {
  const fake = fakeMapAdapterFactory();
  const events = vi.fn(() => ({ connected: true }));
  render(
    <MobileSituationView
      token="11111111-1111-4111-8111-111111111111"
      frameOperationId="11111111-1111-4111-8111-111111111111"
      frameOperationDefaultView={{ lat: 5, lng: 6, zoom: 12 }}
      organizationDefaultView={null}
      tileUrl="t"
      symbols={[]}
      areas={[]}
      kmlOverlays={[]}
      imageOverlays={[]}
      geocoderAttribution="Adresssuche © OpenStreetMap"
      onGeocode={vi.fn(async () => [])}
      factory={fake.factory}
      eventsHook={events}
      name="Stadtlauf"
      closedAt={null}
      situation={SITUATION}
      patients={null}
      {...over}
    />,
  );
  return { events };
}

describe("MobileSituationView", () => {
  it("follows the Rahmeneinsatz live under /m", () => {
    const { events } = renderView();
    expect(events).toHaveBeenCalledWith(
      "/m/11111111-1111-4111-8111-111111111111/events",
      expect.any(Function),
    );
    expect(screen.getByText("Stadtlauf")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Zur Übersicht" })).toHaveAttribute(
      "href",
      "/m",
    );
  });

  it("lists the open Einsätze on demand, without an ETB", async () => {
    renderView();
    await userEvent.click(screen.getByRole("button", { name: "Einsätze (2)" }));

    const e3 = await screen.findByRole("listitem", { name: "Einsatz 3" });
    expect(within(e3).getByText("E 3")).toBeInTheDocument();
    expect(within(e3).getByText("RD 1")).toBeInTheDocument();
    expect(within(e3).getByText("Läufer km 3")).toBeInTheDocument();
    expect(within(e3).getByText("Marktplatz 1")).toBeInTheDocument();
    expect(within(e3).getByText("Abschnitt Start/Ziel")).toBeInTheDocument();
    expect(within(e3).getByText("RK 83/1")).toBeInTheDocument();
    const e4 = screen.getByRole("listitem", { name: "Einsatz 4" });
    expect(
      within(e4).getByText("Kein Fahrzeug zugewiesen"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/ETB/)).toBeNull();
  });

  it("says so when no Einsatz is open", async () => {
    renderView({ situation: { ...SITUATION, incidents: [] } });
    await userEvent.click(screen.getByRole("button", { name: "Einsätze (0)" }));
    expect(
      await screen.findByText("Keine offenen Einsätze."),
    ).toBeInTheDocument();
  });

  it("shows the vehicles by status and the Stellen as separate sums", async () => {
    renderView();
    await userEvent.click(screen.getByRole("button", { name: "Kräfte" }));

    const vehicles = await screen.findByRole("region", { name: "Fahrzeuge" });
    expect(vehicles).toHaveTextContent("Fahrzeuge: 3 (0/2/5/7)");
    expect(vehicles).toHaveTextContent("Einsatzbereit auf Wache1");
    expect(vehicles).toHaveTextContent("Einsatz übernommen2");
    const stations = screen.getByRole("region", { name: "Stellen" });
    expect(stations).toHaveTextContent("Stellen: 1");
    expect(stations).toHaveTextContent("1/2/6/9, +1 zusätzlich, 10 Personen");
    expect(stations).not.toHaveTextContent("veraltet");
  });

  it("shows the number of patients in care and in all, nothing more", () => {
    renderView({ patients: { open: 3, total: 12 } });
    expect(
      screen.getByText("Patienten: 3 in Versorgung, 12 gesamt"),
    ).toBeInTheDocument();
  });

  it("shows no patients without the Patientenprotokoll", () => {
    renderView({ patients: null });
    expect(screen.queryByText(/Patienten/)).toBeNull();
  });

  it("shows per UHS its patients and free places, nothing more", () => {
    renderView({
      patients: { open: 3, total: 12 },
      uhs: [
        {
          name: "UHS Nord",
          patients: 3,
          entrance: 1,
          sections: [{ name: "Liegend", count: 2, places: 4 }],
        },
      ],
    });
    expect(
      screen.getByText("UHS Nord: 3 Patienten · 2 Plätze frei"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Liegend/)).toBeNull();
  });

  it("marks an exercise", () => {
    renderView({ exercise: true });
    expect(screen.getByText("Übung")).toBeInTheDocument();
  });

  it("marks a real Rahmeneinsatz as nothing special", () => {
    renderView();
    expect(screen.queryByText("Übung")).toBeNull();
  });

  it("marks a closed Rahmeneinsatz", () => {
    renderView({ closedAt: new Date() });
    expect(screen.getByText("Abgeschlossen")).toBeInTheDocument();
  });
});
