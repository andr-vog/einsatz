import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
}));

import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import {
  createImageOverlay,
  setImageOverlayVisibility,
} from "@/server/image-overlays/image-overlays";
import { storeOverlayImage } from "@/server/image-overlays/image-storage";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { snapshotDb } from "@/test/db-snapshot";
import { PLACEMENT } from "@/test/frame-operation-fixture";
import {
  expectNonUuidObjectIdRefused,
  expectRouteRequiresEinsatzleiterMobil,
} from "@/test/route-checks";
import { signIn } from "@/test/sign-in";
import { routeParams } from "@/test/upload-request";
import { uploadsDirPerTest } from "@/test/uploads-dir";
import * as route from "./route";
import { GET } from "./route";

const db = () => state.db as Db;
let frameOperationId: string;

const get = (overlayId: string) =>
  GET(
    new Request("http://localhost/"),
    routeParams({ id: frameOperationId, overlayId }),
  );

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db(), caller);
};

beforeEach(async () => {
  state.db = await freshDb();
  frameOperationId = (await aFrameOperation("Lage")).id;
});

expectRouteRequiresEinsatzleiterMobil(
  route,
  { GET: { send: () => get(randomUUID()) } },
  { actAs },
);

describe("signed in as Einsatzleiter mobil", () => {
  beforeEach(() => actAs("einsatzleiter_mobil"));

  expectNonUuidObjectIdRefused(route, {
    GET: {
      send: () => get("marker-icon.png"),
      answer: { status: 404 },
      stored: () => snapshotDb(db()),
    },
  });
});

describe("mobile overlay route", () => {
  uploadsDirPerTest();

  it("serves a visible overlay's image without caching, and answers 404 once it is hidden", async () => {
    await actAs("einsatzleiter_mobil");
    const overlay = await anImageOverlay(
      frameOperationId,
      await storeOverlayImage(frameOperationId, Buffer.from("webp-bytes")),
    );

    const visible = await get(overlay.id);
    expect(visible.status).toBe(200);
    expect(visible.headers.get("cache-control")).toBe("no-store");
    expect(await visible.text()).toBe("webp-bytes");

    await setImageOverlayVisibility(db(), frameOperationId, overlay.id, false);
    expect((await get(overlay.id)).status).toBe(404);
  });

  it("answers 404 for an overlay of another Rahmeneinsatz", async () => {
    await actAs("einsatzleiter_mobil");
    const other = await aFrameOperation("Andere Lage");
    const overlay = await anImageOverlay(other.id, `${other.id}/karte.png`);
    expect((await get(overlay.id)).status).toBe(404);
  });
});

function anImageOverlay(frameOperationId: string, filePath: string) {
  return createImageOverlay(db(), {
    frameOperationId,
    filePath,
    name: "Karte",
    widthPx: 1000,
    heightPx: 1000,
    placement: PLACEMENT,
  });
}

function aFrameOperation(name: string) {
  return insertFrameOperation(db(), { name, description: null });
}
