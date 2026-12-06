import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
    set: () => {},
    delete: () => {},
  }),
}));
vi.mock("@/server/geocoder/photon", () => ({
  photonGeocoder: {
    geocode: async (query: string) =>
      query === "Fernweg 1"
        ? [{ label: "Fernweg 1, Hamburg", lat: 53.55, lng: 9.99 }]
        : [{ label: "Marktplatz 1, Großbottwar", lat: 49.0, lng: 9.29 }],
    reverse: async () => ({
      label: "Marktplatz 1, 71723 Großbottwar",
      lat: 49.0,
      lng: 9.29,
    }),
  },
}));
vi.mock("@/server/what3words/what3words", async (original) => ({
  ...(await original<object>()),
  createWhat3WordsApi: () => ({
    wordsAt: async () => {
      throw new Error("not used");
    },
    positionOf: async (words: string) => ({
      words,
      nearestPlace: "Großbottwar",
      lat: 49.00012,
      lng: 9.29034,
    }),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { listFrameOperations } from "@/server/frame-operations/frame-operations";
import { geocodeGate } from "@/server/geocoder/geocode-service";
import { listEntries } from "@/server/journal/journal";
import { listMapSymbols } from "@/server/mapsymbols/map-symbols";
import { setOrganizationDefaultView } from "@/server/settings/app-settings";
import { what3wordsGate } from "@/server/what3words/what3words-service";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import {
  aFile,
  type Bad,
  form,
  INVALID_FORM_DATA,
  rejects,
  text,
  tooLong,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./actions";

const {
  createFrameOperationAction,
  createSingleIncidentAction,
  locateSiteAction,
  prepareFrameOperationAction,
} = actions;

let db: Db;

const SINGLE = {
  title: "Brand Gartenhaus",
  keyword: null,
  address: null,
  reporter: null,
  reportedAt: null,
  site: null,
  freeText: null,
};

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  await actAs("fuehrung");
});

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: [
    "createFrameOperationAction",
    "prepareFrameOperationAction",
    "createSingleIncidentAction",
    "locateSiteAction",
  ],
});

expectBadCallsRejected(
  actions,
  {
    createFrameOperationAction: [
      rejects("no FormData", INVALID_FORM_DATA, () =>
        createFrameOperationAction({}, "name=x" as Bad),
      ),
      rejects(
        "a Bezeichnung as a file",
        "Die Bezeichnung muss Text sein.",
        () => createFrameOperationAction({}, form({ name: aFile() })),
      ),
      rejects("a Bezeichnung of 201", tooLong("Die Bezeichnung", "200"), () =>
        createFrameOperationAction({}, form({ name: text(201) })),
      ),
      rejects(
        "a Beschreibung as a file",
        "Die Beschreibung muss Text sein.",
        () =>
          createFrameOperationAction(
            {},
            form({ name: "Lage", description: aFile() }),
          ),
      ),
      rejects(
        "a Beschreibung of 2,001",
        tooLong("Die Beschreibung", "2.000"),
        () =>
          createFrameOperationAction(
            {},
            form({ name: "Lage", description: text(2001) }),
          ),
      ),
    ],
    createSingleIncidentAction: [
      rejects("no object", "Ungültige Angaben zum Einsatz.", () =>
        createSingleIncidentAction("x" as Bad),
      ),
      rejects(
        "a blank Bezeichnung",
        "Die Bezeichnung darf nicht leer sein.",
        () => createSingleIncidentAction({ ...SINGLE, title: " " }),
      ),
      rejects("an existing Kartenzeichen", "Ungültige Einsatzstelle.", () =>
        createSingleIncidentAction({
          ...SINGLE,
          site: { mapSymbolId: "00000000-0000-4000-8000-000000000000" } as Bad,
        }),
      ),
      rejects(
        "a reporting time in the future",
        "Der Meldezeitpunkt liegt in der Zukunft.",
        () =>
          createSingleIncidentAction({
            ...SINGLE,
            reportedAt: new Date(Date.now() + 3_600_000).toISOString(),
          }),
      ),
    ],
    locateSiteAction: [
      rejects("an address that is no text", "Ungültige Adresse.", () =>
        locateSiteAction(7 as Bad),
      ),
    ],
    prepareFrameOperationAction: [
      rejects("no FormData", INVALID_FORM_DATA, () =>
        prepareFrameOperationAction({}, "name=x" as Bad),
      ),
      rejects(
        "a Bezeichnung as a file",
        "Die Bezeichnung muss Text sein.",
        () => prepareFrameOperationAction({}, form({ name: aFile() })),
      ),
      rejects("a Bezeichnung of 201", tooLong("Die Bezeichnung", "200"), () =>
        prepareFrameOperationAction({}, form({ name: text(201) })),
      ),
      rejects(
        "a Beschreibung of 2,001",
        tooLong("Die Beschreibung", "2.000"),
        () =>
          prepareFrameOperationAction(
            {},
            form({ name: "Lage", description: text(2001) }),
          ),
      ),
      rejects(
        "a geplanter Beginn as a file",
        "Der geplante Beginn muss Text sein.",
        () =>
          prepareFrameOperationAction(
            {},
            form({ name: "Lage", plannedStart: aFile() }),
          ),
      ),
      rejects(
        "a geplanter Beginn that is no date",
        "Der geplante Beginn ist ungültig.",
        () =>
          prepareFrameOperationAction(
            {},
            form({ name: "Lage", plannedStart: "morgen früh" }),
          ),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("createFrameOperationAction", () => {
  it("stores a Bezeichnung of 200 and a Beschreibung of 2,000 characters, trimmed, and opens the Rahmeneinsatz", async () => {
    const name = text(200);
    const description = text(2000);

    const redirect = await createFrameOperationAction(
      {},
      form({ name: ` ${name} `, description: ` ${description}\n` }),
    ).catch((error: { redirectTo?: string }) => error.redirectTo);

    const [frameOperation] = await listFrameOperations(db);
    expect(frameOperation).toMatchObject({ name, description });
    expect(redirect).toBe(`/rahmeneinsaetze/${frameOperation.id}`);
    expect(frameOperation.exercise).toBe(false);
  });

  it("creates an exercise when Übung/Test is ticked", async () => {
    await createFrameOperationAction(
      {},
      form({ name: "Übung", exercise: "on" }),
    ).catch(() => {});
    const [frameOperation] = await listFrameOperations(db);
    expect(frameOperation).toMatchObject({ exercise: true });
    expect(frameOperation.number).toMatch(/^T-/);
  });
});

describe("prepareFrameOperationAction", () => {
  it("prepares a Dienst with its geplanter Beginn on the Berlin clock and opens it", async () => {
    state.token = await signInAs(db, "chefin", "fuehrung");
    const redirect = await prepareFrameOperationAction(
      {},
      form({
        name: " Weihnachtsmarkt ",
        description: "Sanitätsdienst",
        plannedStart: "2026-12-05T08:00",
      }),
    ).catch((error: { redirectTo?: string }) => error.redirectTo);

    const [frameOperation] = await listFrameOperations(db);
    expect(frameOperation).toMatchObject({
      name: "Weihnachtsmarkt",
      description: "Sanitätsdienst",
      status: "planned",
      plannedStart: new Date("2026-12-05T07:00:00Z"),
    });
    expect(redirect).toBe(`/rahmeneinsaetze/${frameOperation.id}`);
    expect(await listEntries(db, frameOperation.id)).toEqual([]);
    expect(await listLogEntries(db, frameOperation.id)).toMatchObject([
      { kind: "dienst-vorbereitet", actor: "chefin" },
    ]);
  });

  it("prepares an exercise when Übung/Test is ticked", async () => {
    await prepareFrameOperationAction(
      {},
      form({ name: "Übung", exercise: "on" }),
    ).catch(() => {});
    const [frameOperation] = await listFrameOperations(db);
    expect(frameOperation).toMatchObject({ status: "planned", exercise: true });
  });

  it("prepares a Dienst without a geplanter Beginn", async () => {
    await prepareFrameOperationAction(
      {},
      form({ name: "Weihnachtsmarkt" }),
    ).catch(() => {});
    const [frameOperation] = await listFrameOperations(db);
    expect(frameOperation).toMatchObject({
      status: "planned",
      plannedStart: null,
    });
  });
});

describe("createSingleIncidentAction", () => {
  it("creates an Einzeleinsatz with E 1 and opens it", async () => {
    const redirect = await createSingleIncidentAction({
      ...SINGLE,
      keyword: "B 1",
      freeText: "Rauch sichtbar",
      site: { lat: 49.1, lng: 9.2 },
    }).catch((error: { redirectTo?: string }) => error.redirectTo);

    const [frameOperation] = await listFrameOperations(db);
    expect(frameOperation).toMatchObject({
      name: "Brand Gartenhaus",
      kind: "single",
      status: "active",
      defaultView: { lat: 49.1, lng: 9.2, zoom: 16 },
    });
    expect(redirect).toBe(`/rahmeneinsaetze/${frameOperation.id}`);
  });

  it("creates an exercise when asked to", async () => {
    await createSingleIncidentAction({
      ...SINGLE,
      site: null,
      freeText: null,
      exercise: true,
    }).catch(() => {});
    const [frameOperation] = await listFrameOperations(db);
    expect(frameOperation).toMatchObject({ kind: "single", exercise: true });
  });

  it("puts a new Einsatzstelle in the middle of the organisation's Standardausschnitt", async () => {
    await setOrganizationDefaultView(
      db,
      { lat: 49, lng: 9.3, zoom: 13 },
      "chef",
    );

    await createSingleIncidentAction({ ...SINGLE, site: "new" }).catch(
      () => {},
    );

    const [frameOperation] = await listFrameOperations(db);
    expect(await listMapSymbols(db, frameOperation.id)).toMatchObject([
      { lat: 49, lng: 9.3 },
    ]);
  });
});

describe("locateSiteAction", () => {
  it("finds the address within 25 km of the organisation's Standardausschnitt", async () => {
    await setOrganizationDefaultView(
      db,
      { lat: 49, lng: 9.3, zoom: 13 },
      "chef",
    );

    expect(await locateSiteAction("Marktplatz 1")).toEqual({
      hit: { label: "Marktplatz 1, Großbottwar", lat: 49.0, lng: 9.29 },
    });
  });

  it("resolves a What3Words address exactly and notes the address beside it", async () => {
    vi.stubEnv("W3W_API_KEY", "TESTKEY9");
    geocodeGate.reset();
    what3wordsGate.reset();

    const result = await locateSiteAction("///gefüllt.kleiner.nachmittag");

    expect(result).toEqual({
      hit: {
        label: "///gefüllt.kleiner.nachmittag",
        lat: 49.00012,
        lng: 9.29034,
      },
      what3words: true,
      address:
        "Marktplatz 1, 71723 Großbottwar (///gefüllt.kleiner.nachmittag)",
    });
    expect(JSON.stringify(result)).not.toContain("TESTKEY9");
    vi.unstubAllEnvs();
  });

  it("says that What3Words is not set up without a key", async () => {
    vi.stubEnv("W3W_API_KEY", "");
    expect(await locateSiteAction("///gefüllt.kleiner.nachmittag")).toEqual({
      error: "What3Words ist nicht eingerichtet.",
    });
    vi.unstubAllEnvs();
  });

  it("says so for an address further away", async () => {
    await setOrganizationDefaultView(
      db,
      { lat: 49, lng: 9.3, zoom: 13 },
      "chef",
    );

    expect(await locateSiteAction("Fernweg 1")).toEqual({
      error:
        "„Fernweg 1“ nicht im Umkreis von 25 km um die Kartenmitte gefunden.",
    });
  });
});
