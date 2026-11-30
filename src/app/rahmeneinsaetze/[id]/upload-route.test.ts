import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "sec-fetch-mode": "cors" }),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
}));

import { MAX_KML_BYTES } from "@/kml/kmz";
import { assignMember } from "@/server/auth/frame-operation-members";
import { findUserBySessionToken, insertSession } from "@/server/auth/sessions";
import { insertUser } from "@/server/auth/users";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { MAX_UPLOAD_BYTES } from "@/server/image-overlays/image-upload";
import { freshDb } from "@/test/db";
import { multipartRequest } from "@/test/upload-request";
import { formJson, handleUpload } from "./upload-route";

const HOUR = 60 * 60_000;
const LOGIN = Date.parse("2026-10-01T08:00:00Z");

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(LOGIN);
  const db = await freshDb();
  state.db = db;
  const user = await insertUser(db, {
    username: "anna",
    passwordHash: "h",
    role: "fuehrung",
  });
  state.token = "tok";
  await insertSession(db, {
    token: state.token,
    userId: user.id,
    expiresAt: new Date(LOGIN + 30 * 24 * HOUR),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("handleUpload", () => {
  it("counts an upload as use of the session", async () => {
    vi.setSystemTime(LOGIN + 23 * HOUR);
    const response = await handleUpload(
      await multipartRequest("POST", new FormData()),
      "op-1",
      { tooLarge: "zu groß", failed: "fehlgeschlagen" },
      async () => "op-1",
    );
    expect(response.status).toBe(200);

    expect(
      await findUserBySessionToken(
        state.db as Db,
        "tok",
        new Date(LOGIN + 25 * HOUR),
      ),
    ).not.toBeNull();
  });

  it.each([
    ["KML file", MAX_KML_BYTES],
    ["Bild-Overlay file", MAX_UPLOAD_BYTES],
  ])("reads a form carrying a %s of the largest size", async (_, bytes) => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)]), "gross");
    let received: number | undefined;

    const response = await handleUpload(
      await multipartRequest("POST", form),
      "op-1",
      { tooLarge: "zu groß", failed: "fehlgeschlagen" },
      async (_db: unknown, sent: FormData) => {
        received = (sent.get("file") as File).size;
        return "op-1";
      },
    );

    expect(response.status).toBe(200);
    expect(received).toBe(bytes);
  });

  it.each([
    ["its Host", { origin: "https://einsatz.test", host: "einsatz.test" }],
    [
      "the host the reverse proxy forwards",
      {
        origin: "https://einsatz.drk.test",
        host: "app:3000",
        "x-forwarded-host": "einsatz.drk.test, proxy.internal",
      },
    ],
  ])("accepts an upload with an Origin matching %s", async (_, headers) => {
    const response = await handleUpload(
      await multipartRequest("POST", new FormData(), headers),
      "op-1",
      { tooLarge: "zu groß", failed: "fehlgeschlagen" },
      async () => "op-1",
    );

    expect(response.status).toBe(200);
  });
});

describe("formJson", () => {
  it("gives nothing for a field the form does not have", () => {
    expect(formJson(new FormData(), "view")).toBeUndefined();
  });

  it("gives nothing for a field that is not JSON", () => {
    const form = new FormData();
    form.append("view", "{lat: 53.55");

    expect(formJson(form, "view")).toBeUndefined();
  });

  it("refuses with 403 whoever may not work in the Rahmeneinsatz, before running anything", async () => {
    const db = state.db as Db;
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    for (const role of ["mitarbeit", "einsatzleiter_mobil"] as const) {
      const user = await insertUser(db, {
        username: role,
        passwordHash: "h",
        role,
      });
      state.token = `tok-${role}`;
      await insertSession(db, {
        token: state.token,
        userId: user.id,
        expiresAt: new Date(LOGIN + HOUR),
      });
      const run = vi.fn(async () => op.id);

      const response = await handleUpload(
        await multipartRequest("POST", new FormData()),
        op.id,
        { tooLarge: "zu groß", failed: "fehlgeschlagen" },
        run,
      );

      expect(response.status).toBe(403);
      expect(run).not.toHaveBeenCalled();
    }
  });

  it("refuses with 409 an upload into a closed Rahmeneinsatz, before running anything", async () => {
    const db = state.db as Db;
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    await closeFrameOperation(db, op.id);
    const run = vi.fn(async () => op.id);

    const response = await handleUpload(
      await multipartRequest("POST", new FormData()),
      op.id,
      { tooLarge: "zu groß", failed: "fehlgeschlagen" },
      run,
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Der Rahmeneinsatz ist abgeschlossen.",
    });
    expect(run).not.toHaveBeenCalled();
  });

  it("accepts an upload from a Mitarbeit assigned to the Rahmeneinsatz", async () => {
    const db = state.db as Db;
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const carla = await insertUser(db, {
      username: "carla",
      passwordHash: "h",
      role: "mitarbeit",
    });
    await assignMember(db, op.id, carla.id, "anna");
    state.token = "tok-carla";
    await insertSession(db, {
      token: state.token,
      userId: carla.id,
      expiresAt: new Date(LOGIN + HOUR),
    });

    const response = await handleUpload(
      await multipartRequest("POST", new FormData()),
      op.id,
      { tooLarge: "zu groß", failed: "fehlgeschlagen" },
      async () => op.id,
    );

    expect(response.status).toBe(200);
  });
});
