import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import {
  FRAME_OPERATION_CLOSED,
  insertFrameOperation,
  setFrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  createKmlOverlay,
  deleteKmlOverlay,
  listKmlOverlays,
  reloadKmlOverlay,
  setKmlVisibility,
  updateKmlContent,
} from "./kml-overlays";

async function aFrameOperation(db: Awaited<ReturnType<typeof freshDb>>) {
  return insertFrameOperation(db, { name: "Hochwasser", description: null });
}

describe("kml overlays repository", () => {
  it("creates a URL overlay (visible by default) and reads it back", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const overlay = await createKmlOverlay(db, {
      frameOperationId: op.id,
      sourceType: "url",
      sourceUrl: "https://example.com/route.kml",
      name: "Laufstrecke",
      content: "<kml/>",
    });
    expect(overlay).toMatchObject({
      sourceType: "url",
      sourceUrl: "https://example.com/route.kml",
      name: "Laufstrecke",
      visible: true,
    });
    const [loaded] = await listKmlOverlays(db, op.id);
    expect(loaded.content).toBe("<kml/>");
  });

  it("toggles visibility, reloads content, and deletes; scoped to the frame operation", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const other = await aFrameOperation(db);
    const overlay = await createKmlOverlay(db, {
      frameOperationId: op.id,
      sourceType: "file",
      sourceUrl: null,
      name: "f.kml",
      content: "<a/>",
    });

    await setKmlVisibility(db, op.id, overlay.id, false);
    await updateKmlContent(db, op.id, overlay.id, "<b/>");
    const [loaded] = await listKmlOverlays(db, op.id);
    expect(loaded).toMatchObject({ visible: false, content: "<b/>" });
    expect(await listKmlOverlays(db, other.id)).toHaveLength(0);

    await deleteKmlOverlay(db, op.id, overlay.id);
    expect(await listKmlOverlays(db, op.id)).toHaveLength(0);
  });

  it("reloads a URL overlay by re-fetching from its source URL", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const overlay = await createKmlOverlay(db, {
      frameOperationId: op.id,
      sourceType: "url",
      sourceUrl: "https://example.com/route.kml",
      name: "Laufstrecke",
      content: "<old/>",
    });
    await reloadKmlOverlay(db, op.id, overlay.id, async (url) => {
      expect(url).toBe("https://example.com/route.kml");
      return "<new/>";
    });
    const [loaded] = await listKmlOverlays(db, op.id);
    expect(loaded.content).toBe("<new/>");
  });

  it("keeps the content when re-fetching fails", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const overlay = await createKmlOverlay(db, {
      frameOperationId: op.id,
      sourceType: "url",
      sourceUrl: "https://example.com/route.kml",
      name: "Laufstrecke",
      content: "<kml>alt</kml>",
    });

    await expect(
      reloadKmlOverlay(db, op.id, overlay.id, async () => {
        throw new ValidationError("Die Adresse liefert keine KML-Datei.");
      }),
    ).rejects.toThrow("Die Adresse liefert keine KML-Datei.");

    const [loaded] = await listKmlOverlays(db, op.id);
    expect(loaded.content).toBe("<kml>alt</kml>");
  });

  it("refuses to reload a file overlay", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const overlay = await createKmlOverlay(db, {
      frameOperationId: op.id,
      sourceType: "file",
      sourceUrl: null,
      name: "f.kml",
      content: "<a/>",
    });
    await expect(
      reloadKmlOverlay(db, op.id, overlay.id, async () => "<b/>"),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("the name of a new KML-Ebene", () => {
  const TOO_LONG = "Der Name darf höchstens 200 Zeichen lang sein.";
  const NOT_TEXT = "Der Name muss Text sein.";

  async function create(
    name: unknown,
    source: { sourceType: "file" | "url"; sourceUrl: string | null } = {
      sourceType: "file",
      sourceUrl: null,
    },
  ) {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const created = createKmlOverlay(db, {
      frameOperationId: op.id,
      ...source,
      name,
      content: "<kml/>",
    });
    return { created, stored: () => listKmlOverlays(db, op.id) };
  }

  it.each([
    ["201 characters", "x".repeat(201)],
    ["201 characters inside spaces", ` ${"x".repeat(201)} `],
  ])("is refused with %s, and nothing is stored", async (_, name) => {
    const { created, stored } = await create(name);

    await expect(created).rejects.toThrow(new ValidationError(TOO_LONG));
    expect(await stored()).toEqual([]);
  });

  it.each([
    ["200 characters", "x".repeat(200)],
    ["200 umlauts", "ä".repeat(200)],
    ["200 characters inside spaces", `  ${"x".repeat(200)}  `],
  ])("is stored trimmed with %s", async (_, name) => {
    const { created, stored } = await create(name);

    await created;
    expect((await stored())[0].name).toBe(name.trim());
  });

  it.each([
    ["a number", 42],
    ["an object", { name: "Karte" }],
    ["a file", new File(["x"], "karte.kml")],
  ])("is refused as %s, and nothing is stored", async (_, name) => {
    const { created, stored } = await create(name);

    await expect(created).rejects.toThrow(new ValidationError(NOT_TEXT));
    expect(await stored()).toEqual([]);
  });

  it.each(["", "   "])(
    "falls back to „KML-Datei“ for a file given %j",
    async (name) => {
      const { created, stored } = await create(name);

      await created;
      expect((await stored())[0].name).toBe("KML-Datei");
    },
  );

  it.each([
    ["a URL", "https://example.com/route.kml"],
    ["a URL over 200 characters", `https://example.com/${"r".repeat(300)}.kml`],
  ])("falls back to the address for %s given blanks", async (_, url) => {
    const { created, stored } = await create("  ", {
      sourceType: "url",
      sourceUrl: url,
    });

    await created;
    expect((await stored())[0].name).toBe(url);
  });
});

describe.each<{
  name: string;
  change: (db: Db, frameOperationId: string, id: string) => Promise<void>;
}>([
  {
    name: "setKmlVisibility",
    change: (db, op, id) => setKmlVisibility(db, op, id, false),
  },
  {
    name: "updateKmlContent",
    change: (db, op, id) => updateKmlContent(db, op, id, "<kml>neu</kml>"),
  },
  {
    name: "reloadKmlOverlay",
    change: (db, op, id) =>
      reloadKmlOverlay(db, op, id, async () => "<kml>neu</kml>"),
  },
  { name: "deleteKmlOverlay", change: deleteKmlOverlay },
])("$name", ({ change }) => {
  it("refuses a KML-Ebene of another Rahmeneinsatz and leaves it unchanged", async () => {
    const db = await freshDb();
    const { frameOperationId, overlayId } = await aUrlOverlayIn(db);
    const other = await aFrameOperation(db);
    const before = await listKmlOverlays(db, frameOperationId);

    await expect(change(db, other.id, overlayId)).rejects.toThrow(
      new ValidationError("KML-Overlay nicht gefunden."),
    );
    expect(await listKmlOverlays(db, frameOperationId)).toEqual(before);
  });

  it("reports a KML-Ebene that no longer exists", async () => {
    const db = await freshDb();
    const { frameOperationId, overlayId } = await aUrlOverlayIn(db);
    await deleteKmlOverlay(db, frameOperationId, overlayId);

    await expect(change(db, frameOperationId, overlayId)).rejects.toThrow(
      new ValidationError("KML-Overlay nicht gefunden."),
    );
  });
});

describe("reloading a KML-Ebene of another Rahmeneinsatz", () => {
  it("does not fetch its address", async () => {
    const db = await freshDb();
    const { overlayId } = await aUrlOverlayIn(db);
    const other = await aFrameOperation(db);
    const fetched: string[] = [];

    await expect(
      reloadKmlOverlay(db, other.id, overlayId, async (url) => {
        fetched.push(url);
        return "<kml>neu</kml>";
      }),
    ).rejects.toThrow(ValidationError);
    expect(fetched).toEqual([]);
  });
});

async function aUrlOverlayIn(db: Db) {
  const op = await aFrameOperation(db);
  const overlay = await createKmlOverlay(db, {
    frameOperationId: op.id,
    sourceType: "url",
    sourceUrl: "https://example.com/route.kml",
    name: "Laufstrecke",
    content: "<kml>alt</kml>",
  });
  return { frameOperationId: op.id, overlayId: overlay.id };
}

describe("a closed Rahmeneinsatz", () => {
  it("refuses to add, show, reload or delete a KML-Ebene", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const input = {
      frameOperationId: op.id,
      sourceType: "file" as const,
      sourceUrl: null,
      name: "Route",
      content: "<kml/>",
    };
    const overlay = await createKmlOverlay(db, input);
    await setFrameOperationStatus(db, op.id, "closed");
    const before = await listKmlOverlays(db, op.id);

    for (const change of [
      () => createKmlOverlay(db, input),
      () => setKmlVisibility(db, op.id, overlay.id, false),
      () => updateKmlContent(db, op.id, overlay.id, "<kml>neu</kml>"),
      () => deleteKmlOverlay(db, op.id, overlay.id),
    ]) {
      await expect(change()).rejects.toThrow(
        new ValidationError(FRAME_OPERATION_CLOSED),
      );
    }
    expect(await listKmlOverlays(db, op.id)).toEqual(before);
  });
});
