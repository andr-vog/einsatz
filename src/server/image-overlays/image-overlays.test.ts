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
  createImageOverlay,
  deleteImageOverlay,
  getImageOverlay,
  listImageOverlays,
  replaceImageOverlayFile,
  setImageOverlayVisibility,
  updateImagePlacement,
} from "./image-overlays";

async function aFrameOperation(db: Awaited<ReturnType<typeof freshDb>>) {
  return insertFrameOperation(db, { name: "Hochwasser", description: null });
}

const A_PLACEMENT = {
  centerLat: 53.55,
  centerLng: 9.99,
  scaleM: 500,
  rotationDeg: 30,
  opacity: 0.8,
};

describe("image overlays repository", () => {
  it("creates an overlay and reads back its placement", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const overlay = await createImageOverlay(db, {
      frameOperationId: op.id,
      filePath: "op/x/plan.png",
      name: "Lageplan",
      widthPx: 1200,
      heightPx: 800,
      placement: A_PLACEMENT,
    });
    expect(overlay).toMatchObject({
      name: "Lageplan",
      filePath: "op/x/plan.png",
      widthPx: 1200,
      heightPx: 800,
      visible: true,
      placement: A_PLACEMENT,
    });
    const [loaded] = await listImageOverlays(db, op.id);
    expect(loaded.placement).toEqual(A_PLACEMENT);
    expect(await getImageOverlay(db, overlay.id)).toMatchObject({
      id: overlay.id,
      filePath: "op/x/plan.png",
    });
  });

  it("returns null for an id that is not a UUID", async () => {
    const db = await freshDb();
    expect(await getImageOverlay(db, "marker-icon.png")).toBeNull();
  });

  it("finds an overlay by its id in upper case", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const overlay = await createImageOverlay(db, {
      frameOperationId: op.id,
      filePath: "op/x/plan.png",
      name: "Lageplan",
      widthPx: 1200,
      heightPx: 800,
      placement: A_PLACEMENT,
    });
    expect(await getImageOverlay(db, overlay.id.toUpperCase())).toMatchObject({
      id: overlay.id,
    });
  });

  it("updates placement, toggles visibility, and deletes; scoped to the frame operation", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const other = await aFrameOperation(db);
    const overlay = await createImageOverlay(db, {
      frameOperationId: op.id,
      filePath: "op/x/plan.png",
      name: "Plan",
      widthPx: 100,
      heightPx: 100,
      placement: A_PLACEMENT,
    });

    const moved = {
      centerLat: 50,
      centerLng: 8,
      scaleM: 250,
      rotationDeg: 90,
      opacity: 0.5,
    };
    await updateImagePlacement(db, op.id, overlay.id, moved);
    await setImageOverlayVisibility(db, op.id, overlay.id, false);
    const [loaded] = await listImageOverlays(db, op.id);
    expect(loaded).toMatchObject({ visible: false, placement: moved });
    expect(await listImageOverlays(db, other.id)).toHaveLength(0);

    await deleteImageOverlay(db, op.id, overlay.id);
    expect(await listImageOverlays(db, op.id)).toHaveLength(0);
  });

  it("replaces the file and dimensions but keeps placement and visibility", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const overlay = await createImageOverlay(db, {
      frameOperationId: op.id,
      filePath: "op/x/alt.webp",
      name: "Alt",
      widthPx: 1000,
      heightPx: 1000,
      placement: A_PLACEMENT,
    });
    await setImageOverlayVisibility(db, op.id, overlay.id, false);

    await replaceImageOverlayFile(db, op.id, overlay.id, {
      filePath: "op/x/neu.webp",
      name: "Neu",
      widthPx: 3000,
      heightPx: 1500,
    });

    expect(await getImageOverlay(db, overlay.id)).toMatchObject({
      filePath: "op/x/neu.webp",
      name: "Neu",
      widthPx: 3000,
      heightPx: 1500,
      placement: A_PLACEMENT,
      visible: false,
    });
  });

  it("rejects invalid placements and writes nothing", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const base = {
      frameOperationId: op.id,
      filePath: "op/x/plan.png",
      name: "Plan",
      widthPx: 100,
      heightPx: 100,
    };
    const create = (placement: typeof A_PLACEMENT) =>
      createImageOverlay(db, { ...base, placement });

    await expect(
      create({ ...A_PLACEMENT, centerLat: Number.NaN }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      create({ ...A_PLACEMENT, centerLat: 91 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      create({ ...A_PLACEMENT, centerLng: 181 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      create({ ...A_PLACEMENT, opacity: 1.5 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(create({ ...A_PLACEMENT, scaleM: 0 })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      create({ ...A_PLACEMENT, rotationDeg: Number.POSITIVE_INFINITY }),
    ).rejects.toBeInstanceOf(ValidationError);

    expect(await listImageOverlays(db, op.id)).toHaveLength(0);
  });

  it("scaleM<=0 is rejected with the scale message, not the radius message", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    let message = "";
    try {
      await createImageOverlay(db, {
        frameOperationId: op.id,
        filePath: "op/x/plan.png",
        name: "Plan",
        widthPx: 100,
        heightPx: 100,
        placement: { ...A_PLACEMENT, scaleM: -1 },
      });
    } catch (err) {
      message = (err as ValidationError).message;
    }
    expect(message).not.toMatch(/Radius/);
    expect(message).toMatch(/Skalierung/);
  });

  it("updateImagePlacement rejects invalid values and leaves the row unchanged", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const overlay = await createImageOverlay(db, {
      frameOperationId: op.id,
      filePath: "op/x/plan.png",
      name: "Plan",
      widthPx: 100,
      heightPx: 100,
      placement: A_PLACEMENT,
    });

    await expect(
      updateImagePlacement(db, op.id, overlay.id, {
        ...A_PLACEMENT,
        centerLat: Number.NaN,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      updateImagePlacement(db, op.id, overlay.id, {
        ...A_PLACEMENT,
        scaleM: 0,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      updateImagePlacement(db, op.id, overlay.id, {
        ...A_PLACEMENT,
        opacity: 1.5,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      updateImagePlacement(db, op.id, overlay.id, {
        ...A_PLACEMENT,
        rotationDeg: Number.NaN,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    expect((await getImageOverlay(db, overlay.id))?.placement).toEqual(
      A_PLACEMENT,
    );
  });

  it("accepts a finite rotation outside 0–360 without normalizing it", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const overlay = await createImageOverlay(db, {
      frameOperationId: op.id,
      filePath: "op/x/plan.png",
      name: "Plan",
      widthPx: 100,
      heightPx: 100,
      placement: { ...A_PLACEMENT, rotationDeg: 720 },
    });
    expect(overlay.placement.rotationDeg).toBe(720);

    await updateImagePlacement(db, op.id, overlay.id, {
      ...A_PLACEMENT,
      rotationDeg: -30,
    });
    expect((await getImageOverlay(db, overlay.id))?.placement.rotationDeg).toBe(
      -30,
    );
  });
});

const NOT_FOUND = new ValidationError("Bild-Overlay nicht gefunden.");

describe.each<{
  name: string;
  change: (db: Db, frameOperationId: string, id: string) => Promise<unknown>;
}>([
  {
    name: "updateImagePlacement",
    change: (db, op, id) =>
      updateImagePlacement(db, op, id, {
        centerLat: 50,
        centerLng: 8,
        scaleM: 10,
        rotationDeg: 0,
        opacity: 1,
      }),
  },
  {
    name: "setImageOverlayVisibility",
    change: (db, op, id) => setImageOverlayVisibility(db, op, id, false),
  },
  {
    name: "replaceImageOverlayFile",
    change: (db, op, id) =>
      replaceImageOverlayFile(db, op, id, {
        filePath: "op/x/neu.webp",
        name: "Neu",
        widthPx: 30,
        heightPx: 15,
      }),
  },
  { name: "deleteImageOverlay", change: deleteImageOverlay },
])("$name", ({ change }) => {
  it("refuses a Bild-Overlay of another Rahmeneinsatz and leaves it unchanged", async () => {
    const db = await freshDb();
    const { frameOperationId, overlayId } = await anOverlayIn(db);
    const other = await aFrameOperation(db);
    const before = await listImageOverlays(db, frameOperationId);

    await expect(change(db, other.id, overlayId)).rejects.toThrow(NOT_FOUND);
    expect(await listImageOverlays(db, frameOperationId)).toEqual(before);
  });

  it("reports a Bild-Overlay that no longer exists", async () => {
    const db = await freshDb();
    const { frameOperationId, overlayId } = await anOverlayIn(db);
    await deleteImageOverlay(db, frameOperationId, overlayId);

    await expect(change(db, frameOperationId, overlayId)).rejects.toThrow(
      NOT_FOUND,
    );
  });
});

describe("deleteImageOverlay", () => {
  it("returns the file of the deleted Bild-Overlay", async () => {
    const db = await freshDb();
    const { frameOperationId, overlayId } = await anOverlayIn(db);

    expect(await deleteImageOverlay(db, frameOperationId, overlayId)).toEqual({
      filePath: "op/x/alt.webp",
    });
  });
});

async function anOverlayIn(db: Db) {
  const op = await aFrameOperation(db);
  const overlay = await createImageOverlay(db, {
    frameOperationId: op.id,
    filePath: "op/x/alt.webp",
    name: "Alt",
    widthPx: 1000,
    heightPx: 1000,
    placement: A_PLACEMENT,
  });
  return { frameOperationId: op.id, overlayId: overlay.id };
}

describe("a closed Rahmeneinsatz", () => {
  it("refuses to add, place, hide or delete a Bild-Overlay", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const input = {
      frameOperationId: op.id,
      filePath: "op/x/plan.png",
      name: "Lageplan",
      widthPx: 1200,
      heightPx: 800,
      placement: A_PLACEMENT,
    };
    const overlay = await createImageOverlay(db, input);
    await setFrameOperationStatus(db, op.id, "closed");
    const before = await listImageOverlays(db, op.id);

    for (const change of [
      () => createImageOverlay(db, input),
      () =>
        updateImagePlacement(db, op.id, overlay.id, {
          ...A_PLACEMENT,
          scaleM: 900,
        }),
      () => setImageOverlayVisibility(db, op.id, overlay.id, false),
      () => deleteImageOverlay(db, op.id, overlay.id),
    ]) {
      await expect(change()).rejects.toThrow(
        new ValidationError(FRAME_OPERATION_CLOSED),
      );
    }
    expect(await listImageOverlays(db, op.id)).toEqual(before);
  });
});
