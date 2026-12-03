import { describe, expect, it } from "vitest";
import type { AreaGeometry } from "@/map/area";
import type { Db } from "@/server/db/db";
import {
  FRAME_OPERATION_CLOSED,
  insertFrameOperation,
  setFrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  createArea,
  deleteArea,
  listAreas,
  updateAreaGeometry,
  updateAreaStyle,
} from "./areas";

async function aFrameOperation(db: Awaited<ReturnType<typeof freshDb>>) {
  return insertFrameOperation(db, { name: "Hochwasser", description: null });
}

const polygon: AreaGeometry = {
  shape: "polygon",
  points: [
    { lat: 1, lng: 2 },
    { lat: 3, lng: 4 },
    { lat: 5, lng: 6 },
  ],
};
const line: AreaGeometry = {
  shape: "line",
  points: [
    { lat: 1, lng: 2 },
    { lat: 3, lng: 4 },
  ],
};
const circle: AreaGeometry = {
  shape: "circle",
  center: { lat: 53.5, lng: 9.9 },
  radius: 250,
};

/** `n` gültige Stützpunkte. */
const manyPoints = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ lat: 50 + i / 10_000, lng: 8 }));

describe("areas repository", () => {
  it("creates and lists areas with their geometry round-tripped, for all three shapes", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    for (const geometry of [polygon, line, circle]) {
      await createArea(db, {
        frameOperationId: op.id,
        geometry,
        color: "#e2001a",
        opacity: 0.4,
        label: "Zone",
      });
    }
    const areas = await listAreas(db, op.id);
    expect(areas.map((a) => a.geometry)).toEqual([polygon, line, circle]);
    expect(
      areas.every(
        (a) => a.color === "#e2001a" && a.opacity === 0.4 && a.label === "Zone",
      ),
    ).toBe(true);
  });

  it("scopes areas to their frame operation", async () => {
    const db = await freshDb();
    const a = await aFrameOperation(db);
    const b = await aFrameOperation(db);
    await createArea(db, {
      frameOperationId: a.id,
      geometry: circle,
      color: "#000000",
      opacity: 0.5,
      label: "",
    });
    expect(await listAreas(db, b.id)).toHaveLength(0);
  });

  it("updates style and geometry, and deletes", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const area = await createArea(db, {
      frameOperationId: op.id,
      geometry: polygon,
      color: "#000000",
      opacity: 0.5,
      label: "alt",
    });

    await updateAreaStyle(db, op.id, area.id, {
      color: "#00ff00",
      opacity: 0.8,
      label: "neu",
    });
    await updateAreaGeometry(db, op.id, area.id, circle);
    const [loaded] = await listAreas(db, op.id);
    expect(loaded).toMatchObject({
      color: "#00ff00",
      opacity: 0.8,
      label: "neu",
    });
    expect(loaded.geometry).toEqual(circle);

    await deleteArea(db, op.id, area.id);
    expect(await listAreas(db, op.id)).toHaveLength(0);
  });

  it("rejects geometry with an out-of-range point", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const bad: AreaGeometry = {
      shape: "polygon",
      points: [
        { lat: 1, lng: 2 },
        { lat: 200, lng: 4 },
        { lat: 5, lng: 6 },
      ],
    };
    await expect(
      createArea(db, {
        frameOperationId: op.id,
        geometry: bad,
        color: "#e2001a",
        opacity: 0.4,
        label: "",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await listAreas(db, op.id)).toHaveLength(0);
  });

  it("accepts 5000 points", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const geometry: AreaGeometry = { shape: "line", points: manyPoints(5000) };

    await createArea(db, {
      frameOperationId: op.id,
      geometry,
      color: "#e2001a",
      opacity: 0.4,
      label: "",
    });

    expect((await listAreas(db, op.id))[0].geometry).toEqual(geometry);
  });

  it("stores only the fields of the geometry, not whatever else the client sent", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const padded = {
      shape: "circle",
      center: { lat: 53.5, lng: 9.9, note: "x".repeat(1000) },
      radius: 250,
      extra: "x".repeat(1000),
    } as unknown as AreaGeometry;

    const area = await createArea(db, {
      frameOperationId: op.id,
      geometry: padded,
      color: "#e2001a",
      opacity: 0.4,
      label: "",
    });
    await updateAreaGeometry(db, op.id, area.id, {
      shape: "line",
      points: [
        { lat: 1, lng: 2, extra: "x" },
        { lat: 3, lng: 4 },
      ],
      extra: "x",
    } as unknown as AreaGeometry);

    expect((await listAreas(db, op.id))[0].geometry).toEqual(line);
    const { rows } = await db.query<{ geometry: string }>(
      "SELECT geometry::text FROM areas WHERE id = $1",
      [area.id],
    );
    expect(rows[0].geometry).not.toContain("extra");
  });

  it("rejects a circle with a non-positive radius", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const bad: AreaGeometry = {
      shape: "circle",
      center: { lat: 53.55, lng: 9.99 },
      radius: 0,
    };
    await expect(
      createArea(db, {
        frameOperationId: op.id,
        geometry: bad,
        color: "#e2001a",
        opacity: 0.4,
        label: "",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects a style with opacity out of range", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const area = await createArea(db, {
      frameOperationId: op.id,
      geometry: polygon,
      color: "#e2001a",
      opacity: 0.4,
      label: "",
    });
    await expect(
      updateAreaStyle(db, op.id, area.id, {
        color: "#e2001a",
        opacity: 2,
        label: "",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it.each<{ name: string; geometry: AreaGeometry; message: string }>([
    {
      name: "a polygon of 2 points",
      geometry: { shape: "polygon", points: polygon.points.slice(0, 2) },
      message: "Ein Polygon braucht mindestens 3 Punkte.",
    },
    {
      name: "a line of 1 point",
      geometry: { shape: "line", points: line.points.slice(0, 1) },
      message: "Eine Linie braucht mindestens 2 Punkte.",
    },
    {
      name: "a line without points",
      geometry: { shape: "line", points: [] },
      message: "Eine Linie braucht mindestens 2 Punkte.",
    },
    {
      name: "a polygon of 5001 points",
      geometry: { shape: "polygon", points: manyPoints(5001) },
      message: "Ein Bereich hat höchstens 5000 Punkte.",
    },
    {
      name: "a line of 5001 points",
      geometry: { shape: "line", points: manyPoints(5001) },
      message: "Ein Bereich hat höchstens 5000 Punkte.",
    },
    {
      name: "a circle of more than 1000 km radius",
      geometry: {
        shape: "circle",
        center: { lat: 50, lng: 8 },
        radius: 1_000_001,
      },
      message: "Der Radius darf höchstens 1000 km betragen.",
    },
  ])("rejects $name and stores nothing", async ({ geometry, message }) => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await expect(
      createArea(db, {
        frameOperationId: op.id,
        geometry,
        color: "#e2001a",
        opacity: 0.4,
        label: "",
      }),
    ).rejects.toThrow(new ValidationError(message));
    expect(await listAreas(db, op.id)).toHaveLength(0);
  });
});

describe.each<{
  name: string;
  change: (db: Db, frameOperationId: string, id: string) => Promise<void>;
}>([
  {
    name: "updateAreaStyle",
    change: (db, op, id) =>
      updateAreaStyle(db, op, id, { color: "#00ff00", opacity: 1, label: "" }),
  },
  {
    name: "updateAreaGeometry",
    change: (db, op, id) => updateAreaGeometry(db, op, id, circle),
  },
  { name: "deleteArea", change: (db, op, id) => deleteArea(db, op, id) },
])("$name", ({ change }) => {
  async function anAreaIn(db: Db) {
    const op = await aFrameOperation(db);
    const area = await createArea(db, {
      frameOperationId: op.id,
      geometry: polygon,
      color: "#e2001a",
      opacity: 0.4,
      label: "Zone",
    });
    return { frameOperationId: op.id, areaId: area.id };
  }

  it("refuses a Bereich of another Rahmeneinsatz and leaves it unchanged", async () => {
    const db = await freshDb();
    const { frameOperationId, areaId } = await anAreaIn(db);
    const other = await aFrameOperation(db);
    const before = await listAreas(db, frameOperationId);

    await expect(change(db, other.id, areaId)).rejects.toThrow(
      new ValidationError("Bereich nicht gefunden."),
    );
    expect(await listAreas(db, frameOperationId)).toEqual(before);
  });

  it("reports a Bereich that no longer exists", async () => {
    const db = await freshDb();
    const { frameOperationId, areaId } = await anAreaIn(db);
    await deleteArea(db, frameOperationId, areaId);

    await expect(change(db, frameOperationId, areaId)).rejects.toThrow(
      new ValidationError("Bereich nicht gefunden."),
    );
  });
});

describe("a closed Rahmeneinsatz", () => {
  it("refuses to create, restyle, reshape or delete a Bereich", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const style = { color: "#e2001a", opacity: 0.4, label: "Zone" };
    const area = await createArea(db, {
      frameOperationId: op.id,
      geometry: polygon,
      ...style,
    });
    await setFrameOperationStatus(db, op.id, "closed");
    const before = await listAreas(db, op.id);

    for (const change of [
      () =>
        createArea(db, { frameOperationId: op.id, geometry: line, ...style }),
      () => updateAreaStyle(db, op.id, area.id, { ...style, label: "neu" }),
      () => updateAreaGeometry(db, op.id, area.id, circle),
      () => deleteArea(db, op.id, area.id),
    ]) {
      await expect(change()).rejects.toThrow(
        new ValidationError(FRAME_OPERATION_CLOSED),
      );
    }
    expect(await listAreas(db, op.id)).toEqual(before);
  });
});
