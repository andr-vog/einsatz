import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";
import { backdateClosing } from "@/test/closing";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
  patientRecords: false,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("@/server/patient-records/patient-db", () => ({
  getPatientDb: () => state.db,
  patientRecordsEnabled: () => state.patientRecords,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import {
  MobileSituationView,
  type MobileSituationViewProps,
} from "@/mobile/MobileSituationView";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { createImageOverlay } from "@/server/image-overlays/image-overlays";
import { createIncident } from "@/server/incidents/incidents";
import { createStation } from "@/server/strength/stations";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { PLACEMENT } from "@/test/frame-operation-fixture";
import { expectPageForEinsatzleiterMobil } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import MobileFrameOperationPage from "./page";

let db: Db;
let frameOperationId: string;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

const visit = async (id = frameOperationId) => {
  const page = (await MobileFrameOperationPage({
    params: Promise.resolve({ id }),
  })) as ReactElement<{ children: ReactElement[] }>;
  return page.props.children.find(
    (child) => child.type === MobileSituationView,
  ) as ReactElement<MobileSituationViewProps>;
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  frameOperationId = (
    await insertFrameOperation(db, { name: "Stadtlauf", description: null })
  ).id;
  state.patientRecords = false;
});

expectPageForEinsatzleiterMobil(MobileFrameOperationPage, {
  actAs,
  props: () => ({ params: Promise.resolve({ id: frameOperationId }) }),
});

describe("mobile Rahmeneinsatz page", () => {
  beforeEach(() => actAs("einsatzleiter_mobil"));

  it("shows the map with its routes under /m, and the open Einsätze", async () => {
    const overlay = await createImageOverlay(db, {
      frameOperationId,
      filePath: `${frameOperationId}/plan.webp`,
      name: "Plan",
      widthPx: 200,
      heightPx: 100,
      placement: PLACEMENT,
    });
    await createIncident(db, {
      frameOperationId,
      title: "Läufer km 3",
      actor: "anna",
    });

    const view = await visit();

    expect(view.props.name).toBe("Stadtlauf");
    expect(view.props.tileUrl).toBe(
      `/m/${frameOperationId}/kacheln/{source}/{z}/{x}/{y}.png`,
    );
    expect(view.props.imageOverlays.map((o) => o.imageUrl)).toEqual([
      `/m/${frameOperationId}/overlays/${overlay.id}?v=plan.webp`,
    ]);
    expect(view.props.situation.incidents.map((i) => i.title)).toEqual([
      "Läufer km 3",
    ]);
  });

  it("shows the Einsatzstellen on the map only as „E 3“, as on an Ansichtslink", async () => {
    await createIncident(db, {
      frameOperationId,
      title: "Läufer km 3",
      site: { lat: 50, lng: 8 },
      actor: "anna",
    });
    const view = await visit();
    expect(JSON.stringify(view.props.symbols)).not.toContain("Läufer");
  });

  it("counts the patients only where the Patientenprotokoll is set up", async () => {
    expect((await visit()).props.patients).toBeNull();
    state.patientRecords = true;
    expect((await visit()).props.patients).toEqual({ open: 0, total: 0 });
  });

  it("gives the Belegung of each UHS only where the Patientenprotokoll is set up", async () => {
    await createStation(db, {
      frameOperationId,
      name: "UHS Nord",
      kind: "uhs",
      author: "anna",
    });
    expect((await visit()).props.uhs).toEqual([]);
    state.patientRecords = true;
    expect((await visit()).props.uhs).toEqual([
      expect.objectContaining({ name: "UHS Nord", patients: 0 }),
    ]);
  });

  it("sends a Rahmeneinsatz closed more than 24 hours ago back to the overview", async () => {
    await closeFrameOperation(db, frameOperationId);
    await backdateClosing(db, frameOperationId, "25 hours");
    await expect(visit()).rejects.toMatchObject({ redirectTo: "/m" });
  });

  it("sends an unknown id back to the overview", async () => {
    await expect(visit("kein-rahmeneinsatz")).rejects.toMatchObject({
      redirectTo: "/m",
    });
  });
});
