import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@/test/render";
import { formatDuration, WidgetContent } from "./DashboardWidgets";
import {
  dashboardData,
  entry,
  incident,
  minutesAgo,
  NOW,
  vehicle,
} from "./data.fixtures";
import { addWidget, type Widget, type WidgetKind } from "./layout";

const widgetOf = (kind: WidgetKind, settings?: object): Widget => {
  const [w] = addWidget([], kind);
  return (
    settings ? { ...w, settings: { ...w.settings, ...settings } } : w
  ) as Widget;
};

function show(
  kind: WidgetKind,
  data = dashboardData(),
  settings?: object,
  onOpenIncident = vi.fn(),
) {
  render(
    <WidgetContent
      widget={widgetOf(kind, settings)}
      data={data}
      now={NOW}
      onOpenIncident={onOpenIncident}
    />,
  );
  return onOpenIncident;
}

describe("Baustein Fahrzeuge", () => {
  it("shows each vehicle with status, type, where it is and since when", () => {
    show("fahrzeuge");
    const rtw = screen.getByRole("button", { name: /RTW 1, Am Einsatzort/ });
    expect(within(rtw).getByText("4")).toBeInTheDocument();
    expect(within(rtw).getByText(/RTW · E 1/)).toBeInTheDocument();
    expect(within(rtw).getByText("10 min")).toBeInTheDocument();
    expect(
      screen.getByRole("article", { name: /KTW 2, Einsatzbereit auf Wache/ }),
    ).toHaveTextContent("KTW · Pool");
  });

  it("opens the Einsatz of a vehicle in the main window", () => {
    const open = show("fahrzeuge");
    fireEvent.click(screen.getByRole("button", { name: /RTW 1/ }));
    expect(open).toHaveBeenCalledWith(1);
  });

  it("shows a speech request, a Bereitstellungsraum and a foreign vehicle", () => {
    show(
      "fahrzeuge",
      dashboardData({
        vehicles: [
          vehicle("KTW 3", {
            speechRequest: 0,
            stagingRoomName: "BR Nord",
            foreign: true,
          }),
        ],
      }),
    );
    expect(screen.getByText("Priorisierter Sprechwunsch")).toBeInTheDocument();
    expect(screen.getByText(/RTW · Fremd · BR Nord/)).toBeInTheDocument();
  });

  it("applies its filter", () => {
    show("fahrzeuge", dashboardData(), { show: "pool" });
    expect(screen.queryByText("RTW 1")).not.toBeInTheDocument();
    expect(screen.getByText("KTW 2")).toBeInTheDocument();
  });

  it("says when there is nothing to show", () => {
    show("fahrzeuge", dashboardData({ vehicles: [] }));
    expect(screen.getByText("Keine Fahrzeuge.")).toBeInTheDocument();
  });
});

describe("Baustein Statusübersicht", () => {
  it("counts vehicles per status and speech requests", () => {
    show(
      "statusuebersicht",
      dashboardData({
        vehicles: [
          vehicle("A", { status: 2 }),
          vehicle("B", { status: 2, speechRequest: 5 }),
          vehicle("C", { status: 4 }),
        ],
      }),
    );
    expect(screen.getByTitle("Einsatzbereit auf Wache")).toHaveTextContent(
      "2Status 2",
    );
    expect(screen.getByTitle("Am Einsatzort")).toHaveTextContent("1Status 4");
    expect(screen.getByText("Sprechwunsch").parentElement).toHaveTextContent(
      "1",
    );
  });

  it("says when no vehicle is deployed", () => {
    show("statusuebersicht", dashboardData({ vehicles: [] }));
    expect(screen.getByText("Keine Fahrzeuge eingesetzt.")).toBeInTheDocument();
  });
});

describe("Baustein Einsätze", () => {
  it("shows open Einsätze with keyword, place, vehicles, patients and age", () => {
    show(
      "einsaetze",
      dashboardData({
        incidents: [
          incident(1, {
            keyword: "RD 1",
            title: "Läufer km 3",
            address: "Hauptstraße 1",
            sectionName: "Nord",
            callSigns: ["RTW 1", "KTW 2"],
            patients: 2,
            reportedAt: minutesAgo(65),
          }),
        ],
      }),
    );
    expect(screen.getByText("RD 1 · Läufer km 3")).toBeInTheDocument();
    expect(screen.getByText("Hauptstraße 1 · Nord")).toBeInTheDocument();
    expect(screen.getByText("RTW 1, KTW 2")).toBeInTheDocument();
    expect(screen.getByText("P 2")).toBeInTheDocument();
    expect(screen.getByText("1 h 05")).toBeInTheDocument();
  });

  it("opens an Einsatz in the main window", () => {
    const open = show("einsaetze");
    fireEvent.click(
      screen.getByRole("button", { name: "E 1 im Hauptfenster öffnen" }),
    );
    expect(open).toHaveBeenCalledWith(1);
  });

  it("shows closed ones of the last hours as done when set", () => {
    show(
      "einsaetze",
      dashboardData({ incidents: [incident(2, { closedAt: minutesAgo(10) })] }),
      { closedHours: 1 },
    );
    expect(screen.getByText("erledigt")).toBeInTheDocument();
  });

  it("says when there is no open Einsatz", () => {
    show("einsaetze", dashboardData({ incidents: [] }));
    expect(screen.getByText("Keine offenen Einsätze.")).toBeInTheDocument();
  });
});

describe("Baustein Stärke", () => {
  it("shows the sum and the last report of each Stelle", () => {
    show("staerke");
    expect(
      screen.getByText(/10 Personen \(\+1 zusätzlich\)/),
    ).toBeInTheDocument();
    expect(screen.getByText("UHS 1")).toBeInTheDocument();
    expect(screen.getByText("Posten 2").closest("tr")).toHaveTextContent("–");
  });

  it("shows only the sum when set", () => {
    show("staerke", dashboardData(), { stations: false });
    expect(screen.queryByText("UHS 1")).not.toBeInTheDocument();
  });
});

describe("Baustein Patienten", () => {
  it("shows the figures only", () => {
    show("patienten");
    expect(screen.getByText("in Versorgung").parentElement).toHaveTextContent(
      "3",
    );
    expect(screen.getByText("gesamt").parentElement).toHaveTextContent("7");
    expect(screen.getByText("ohne Einsatz").parentElement).toHaveTextContent(
      "1",
    );
  });

  it("says when there are no figures", () => {
    show("patienten", dashboardData({ patients: null }));
    expect(screen.getByText("Keine Patientenzahlen.")).toBeInTheDocument();
  });
});

describe("Baustein ETB", () => {
  it("shows the newest entries with time, number and route", () => {
    show(
      "etb",
      dashboardData({
        journal: [
          entry("12", {
            text: "Lage ruhig",
            sender: "UHS 1",
            recipient: "EL",
            channel: "Funk",
          }),
        ],
      }),
    );
    expect(screen.getByText("Lage ruhig")).toBeInTheDocument();
    expect(
      screen.getByText(/· 12 · Von UHS 1 an EL · Funk/),
    ).toBeInTheDocument();
  });

  it("strikes through annulled entries and limits the count", () => {
    show(
      "etb",
      dashboardData({
        journal: [entry("2", { annulled: true }), entry("1")],
      }),
      { count: 1 },
    );
    expect(screen.getByText("Eintrag 2").parentElement).toHaveClass(
      "dashboard-entry--annulled",
    );
    expect(screen.queryByText("Eintrag 1")).not.toBeInTheDocument();
  });

  it("says when there are no entries", () => {
    show("etb", dashboardData({ journal: [] }));
    expect(screen.getByText("Keine Einträge.")).toBeInTheDocument();
  });
});

describe("Baustein Uhr", () => {
  it("shows the time and how long the Rahmeneinsatz runs", () => {
    show("uhr");
    expect(screen.getByText("20:00:00")).toBeInTheDocument();
    expect(screen.getByText("Einsatzdauer 2:05 h")).toBeInTheDocument();
  });

  it("shows a prepared Rahmeneinsatz without a duration", () => {
    const data = dashboardData();
    show("uhr", {
      ...data,
      frameOperation: { ...data.frameOperation, status: "planned" },
    });
    expect(screen.getByText("in Vorbereitung")).toBeInTheDocument();
  });
});

describe("formatDuration", () => {
  it("counts hours and days", () => {
    expect(formatDuration(minutesAgo(5), NOW)).toBe("0:05 h");
    expect(formatDuration(minutesAgo(26 * 60 + 1), NOW)).toBe("1 d 2:01 h");
  });
});
