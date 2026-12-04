import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/app/action-result";
import type { Db } from "@/server/db/db";

// IO-/Trust-Grenzen faken, damit die echte Routen-Logik unverändert läuft.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
  revalidatedPaths: [] as string[],
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => state.revalidatedPaths.push(path),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
    set: () => {},
    delete: () => {},
  }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import * as repo from "@/server/image-overlays/image-overlays";
import {
  createImageOverlay,
  getImageOverlay,
  type ImageOverlay,
  listImageOverlays,
  setImageOverlayVisibility,
} from "@/server/image-overlays/image-overlays";
import { storeOverlayImage } from "@/server/image-overlays/image-storage";
import { freshDb } from "@/test/db";
import { snapshotDbAndUploads } from "@/test/db-snapshot";
import { liveEventsFor } from "@/test/live-events";
import {
  expectNonUuidObjectIdRefused,
  expectRouteRequiresLogin,
  expectUploadRules,
  type SendAs,
} from "@/test/route-checks";
import { signIn } from "@/test/sign-in";
import { multipartRequest, routeParams } from "@/test/upload-request";
import { uploadsDirPerTest } from "@/test/uploads-dir";
import * as route from "./route";
import { GET, PUT } from "./route";

const EMBED_FAILED = "Das Bild konnte nicht eingebunden werden.";
const NOT_A_UUID = "marker-icon.png";

const A_PLACEMENT = {
  centerLat: 53.55,
  centerLng: 9.99,
  scaleM: 500,
  rotationDeg: 30,
  opacity: 0.8,
};

const db = () => state.db as Db;

const uploadsDir = uploadsDirPerTest();
let frameOperationId: string;
let overlay: ImageOverlay;

beforeEach(async () => {
  state.db = await freshDb();
  state.token = await signIn(db());
  state.revalidatedPaths = [];
  frameOperationId = (await aFrameOperation("Lage")).id;
  overlay = await createImageOverlay(db(), {
    frameOperationId,
    filePath: await storeOverlayImage(frameOperationId, Buffer.from("alt")),
    name: "Alt",
    widthPx: 1000,
    heightPx: 1000,
    placement: A_PLACEMENT,
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
});

const sendAs: SendAs = async (caller) => {
  if (caller === "anonymous") state.token = undefined;
  else if (caller === "an unknown session") state.token = "no-such-session";
  else state.token = await signIn(db());
};

type Ids = { id?: string; overlayId?: string };

/** Die Adresse des Overlays; `ids` ersetzt Rahmeneinsatz- oder Overlay-ID. */
const params = (ids: Ids) =>
  routeParams({ id: frameOperationId, overlayId: overlay.id, ...ids });

const get = (ids: Ids = {}) =>
  GET(new Request("http://localhost/"), params(ids));

const put = (request: Request, ids: Ids = {}) => PUT(request, params(ids));

const putPng = async (ids: Ids = {}) =>
  put(await multipartRequest("PUT", fileForm(await pngFile(600, 300))), ids);

/** IDs, die es nicht gibt: Die Anmeldung wird vor ihnen geprüft. */
const NO_SUCH_IDS = { id: "op-1", overlayId: "ov-1" };

expectRouteRequiresLogin(
  route,
  {
    GET: { send: () => get(NO_SUCH_IDS), answer: { redirectTo: "/login" } },
    PUT: { send: () => putPng(NO_SUCH_IDS), answer: { status: 401 } },
  },
  { sendAs },
);

expectNonUuidObjectIdRefused(route, {
  GET: {
    send: () => get({ overlayId: NOT_A_UUID }),
    answer: { status: 404 },
    stored: () => snapshotDbAndUploads(db(), uploadsDir()),
  },
  PUT: {
    send: () => putPng({ overlayId: NOT_A_UUID }),
    answer: { status: 400, error: "Ungültige ID." },
    stored: () => snapshotDbAndUploads(db(), uploadsDir()),
  },
});

expectUploadRules(
  route,
  {
    PUT: {
      send: (request) => put(request),
      tooLarge: "Die Datei ist größer als 20 MB.",
      stored: () => snapshotDbAndUploads(db(), uploadsDir()),
    },
  },
  { sendAs },
);

describe("GET /rahmeneinsaetze/[id]/overlays/[overlayId]", () => {
  it("serves a hidden Bild-Overlay to the Lageansicht", async () => {
    await setImageOverlayVisibility(db(), frameOperationId, overlay.id, false);

    const response = await get();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("alt");
  });
});

describe("PUT /rahmeneinsaetze/[id]/overlays/[overlayId]", () => {
  it("replaces the file and refreshes the Rahmeneinsatz", async () => {
    const { result: response, events } = await liveEventsFor(
      frameOperationId,
      () => putPng(),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
    expect(events).toBe(1);
    expect(await getImageOverlay(db(), overlay.id)).toMatchObject({
      name: "neu.png",
    });
  });

  it("shows the embed failure message and logs the error when the database update fails", async () => {
    const dbDown = new Error("db down");
    vi.spyOn(repo, "replaceImageOverlayFile").mockRejectedValueOnce(dbDown);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await putImageOverlayFile(await pngFile(600, 300));

    expect(result).toEqual({ error: EMBED_FAILED });
    expect(errorLog).toHaveBeenCalledWith(expect.anything(), dbDown);
  });

  it("asks for a file and changes nothing when none was sent", async () => {
    const result = await putImageOverlayFile("keine-datei");

    expect(result).toEqual({ error: "Keine Datei ausgewählt." });
    expect(await getImageOverlay(db(), overlay.id)).toEqual(overlay);
  });

  it("answers 400 for an Rahmeneinsatz-ID that is not a UUID and changes nothing", async () => {
    const before = await snapshotDbAndUploads(db(), uploadsDir());

    const response = await putPng({ id: "op-1" });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Ungültige ID." });
    expect(await snapshotDbAndUploads(db(), uploadsDir())).toEqual(before);
  });
});

/** Ein Upload, der festhält, ob jemand seinen Body gelesen hat. */
function watchedUpload(): { request: Request; wasRead: () => boolean } {
  let read = false;
  const body = new ReadableStream(
    {
      pull(controller) {
        read = true;
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  const request = new Request("http://localhost/", {
    method: "PUT",
    body,
    headers: { "content-type": "multipart/form-data; boundary=x" },
    duplex: "half",
  } as RequestInit);
  return { request, wasRead: () => read };
}

describe("PUT /rahmeneinsaetze/[id]/overlays/[overlayId] for a Bild-Overlay that is not there", () => {
  it("refuses an unknown Bild-Overlay before reading the upload", async () => {
    const upload = watchedUpload();

    const response = await put(upload.request, { overlayId: randomUUID() });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "Bild-Overlay nicht gefunden.",
    });
    expect(upload.wasRead()).toBe(false);
  });

  it("refuses a Bild-Overlay of another Rahmeneinsatz before reading the upload", async () => {
    const other = await aFrameOperation("B");
    const upload = watchedUpload();

    const response = await put(upload.request, { id: other.id });

    expect(response.status).toBe(404);
    expect(upload.wasRead()).toBe(false);
  });

  it("refuses an Overlay-ID that is not a UUID before reading the upload", async () => {
    const upload = watchedUpload();

    const response = await put(upload.request, { overlayId: NOT_A_UUID });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Ungültige ID." });
    expect(upload.wasRead()).toBe(false);
  });
});

describe("PUT /rahmeneinsaetze/[id]/overlays/[overlayId] under another Rahmeneinsatz", () => {
  it("refuses a file for a Bild-Overlay of another Rahmeneinsatz before processing it and changes nothing", async () => {
    const other = await aFrameOperation("B");
    const before = await snapshotDbAndUploads(db(), uploadsDir());

    const response = await put(
      await multipartRequest("PUT", fileForm(aBrokenPng())),
      { id: other.id },
    );

    expect(await response.json()).toEqual({
      error: "Bild-Overlay nicht gefunden.",
    });
    expect(await snapshotDbAndUploads(db(), uploadsDir())).toEqual(before);
  });

  it("refreshes no Rahmeneinsatz", async () => {
    const other = await aFrameOperation("B");
    const { result: eventsOfB, events: eventsOfA } = await liveEventsFor(
      frameOperationId,
      async () =>
        (await liveEventsFor(other.id, () => putPng({ id: other.id }))).events,
    );

    expect([eventsOfA, eventsOfB]).toEqual([0, 0]);
    expect(state.revalidatedPaths).toEqual([]);
    expect(await listImageOverlays(db(), frameOperationId)).toEqual([overlay]);
  });
});

/** Sendet `file` wie der Browser an die Adresse des Overlays. */
async function putImageOverlayFile(file: File | string): Promise<ActionResult> {
  const response = await put(await multipartRequest("PUT", fileForm(file)));
  return response.json();
}

function fileForm(file: File | string): FormData {
  const form = new FormData();
  form.append("file", file);
  return form;
}

function aFrameOperation(name: string) {
  return insertFrameOperation(db(), { name, description: null });
}

function pngFile(width: number, height: number): Promise<File> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 1, g: 2, b: 3 } },
  })
    .png()
    .toBuffer()
    .then(
      (buf) =>
        new File([new Uint8Array(buf)], "neu.png", { type: "image/png" }),
    );
}

function aBrokenPng(): File {
  return new File([new Uint8Array([1, 2, 3])], "kaputt.png", {
    type: "image/png",
  });
}
