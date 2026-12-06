import type {
  DashboardData,
  DashboardIncident,
  DashboardJournalEntry,
  DashboardVehicle,
} from "./data";

/** Testdaten der Dashboard-Bausteine. */

export const NOW = Date.parse("2026-12-06T19:00:00Z");
export const minutesAgo = (minutes: number) =>
  new Date(NOW - minutes * 60_000).toISOString();

export const vehicle = (
  callSign: string,
  more: Partial<DashboardVehicle> = {},
): DashboardVehicle => ({
  id: `v-${callSign}`,
  callSign,
  vehicleType: "RTW",
  organizationalUnitName: "OV Musterstadt",
  crew: { leaders: 0, subLeaders: 1, crew: 1 },
  status: 2,
  statusChangedAt: minutesAgo(10),
  speechRequest: null,
  incidentNumber: null,
  stagingRoomName: null,
  foreign: false,
  ...more,
});

export const incident = (
  number: number,
  more: Partial<DashboardIncident> = {},
): DashboardIncident => ({
  id: `i-${number}`,
  number,
  title: `Einsatz ${number}`,
  keyword: null,
  address: null,
  sectionName: null,
  callSigns: [],
  reportedAt: minutesAgo(30),
  openedAt: minutesAgo(30),
  closedAt: null,
  patients: 0,
  ...more,
});

export const entry = (
  numberLabel: string,
  more: Partial<DashboardJournalEntry> = {},
): DashboardJournalEntry => ({
  id: `e-${numberLabel}`,
  numberLabel,
  createdAt: minutesAgo(5),
  text: `Eintrag ${numberLabel}`,
  manual: true,
  annulled: false,
  author: "anna",
  sender: null,
  recipient: null,
  channel: null,
  ...more,
});

export const dashboardData = (
  more: Partial<DashboardData> = {},
): DashboardData => ({
  frameOperation: {
    id: "7c361d59-93a9-47b1-82a0-6dd021e1bb3a",
    number: "2026-014",
    name: "Stadtlauf",
    status: "active",
    exercise: false,
    startedAt: minutesAgo(125),
  },
  vehicles: [
    vehicle("RTW 1", { status: 4, incidentNumber: 1 }),
    vehicle("KTW 2", { vehicleType: "KTW" }),
  ],
  incidents: [incident(1, { callSigns: ["RTW 1"], keyword: "RD 1" })],
  strength: {
    total: {
      leaders: 1,
      subLeaders: 2,
      crew: 6,
      additionalPersonnel: 1,
      stationCount: 1,
      oldestReportedAt: minutesAgo(20),
    },
    stations: [
      {
        name: "UHS 1",
        latest: {
          leaders: 1,
          subLeaders: 2,
          crew: 6,
          additionalPersonnel: 1,
          reportedAt: minutesAgo(20),
        },
      },
      { name: "Posten 2", latest: null },
    ],
  },
  patients: { open: 3, total: 7, withoutIncident: 1 },
  journal: [entry("12", { channel: "Funk", sender: "UHS 1" }), entry("11")],
  uhs: [
    {
      name: "UHS 1",
      patients: 4,
      entrance: 1,
      sections: [
        { name: "Sichtung", count: 0, places: null },
        { name: "Liegend", count: 3, places: 3 },
      ],
    },
  ],
  stagingRooms: [
    {
      name: "BR Nord",
      vehicles: [{ vehicleId: "v-KTW 2", arrivedAt: minutesAgo(40) }],
    },
    { name: "BR Süd", vehicles: [] },
  ],
  note: {
    text: "Kanal 1: Führung\nKanal 2: Sanität",
    updatedAt: minutesAgo(15),
    updatedBy: "anna",
  },
  map: {
    tileUrl: "/kacheln/{source}/{z}/{x}/{y}.png",
    frameOperationDefaultView: { lat: 48.98, lng: 9.28, zoom: 14 },
    organizationDefaultView: null,
    symbols: [],
    areas: [],
    kmlOverlays: [],
    imageOverlays: [],
  },
  ...more,
});
