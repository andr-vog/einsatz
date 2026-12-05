import { describe, expect, it } from "vitest";
import type { FrameExtraField } from "@/patient-records/frame-settings";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  ALL_KINDS_DISABLED,
  assertFramePatientSettings,
  EXTRA_FIELDS_MAX,
  readFramePatientSettings,
  saveFramePatientSettings,
} from "./frame-settings";

const laeufer: FrameExtraField = {
  kind: "custom",
  id: "eigen-re-laeufer",
  type: "text",
  label: "Läufernummer",
  required: true,
  choices: [],
  kinds: ["patientenprotokoll", "kleines-protokoll"],
};

describe("assertFramePatientSettings", () => {
  it("sortiert die Protokollarten in die feste Reihenfolge", () => {
    expect(
      assertFramePatientSettings({
        disabledKinds: ["verzichtserklaerung", "einfaches-ereignis"],
        extraFields: [{ ...laeufer, label: "  Läufernummer " }],
      }),
    ).toEqual({
      disabledKinds: ["einfaches-ereignis", "verzichtserklaerung"],
      extraFields: [
        { ...laeufer, kinds: ["kleines-protokoll", "patientenprotokoll"] },
      ],
    });
  });

  it("lässt nicht alle Protokollarten abschalten", () => {
    expect(() =>
      assertFramePatientSettings({
        disabledKinds: [
          "einfaches-ereignis",
          "kleines-protokoll",
          "verzichtserklaerung",
          "patientenprotokoll",
        ],
        extraFields: [],
      }),
    ).toThrow(ALL_KINDS_DISABLED);
  });

  it.each([
    ["unbekannte Protokollart", { disabledKinds: ["x"], extraFields: [] }],
    ["kein Objekt", "x"],
    [
      "Feld ohne Protokollart",
      { disabledKinds: [], extraFields: [{ ...laeufer, kinds: [] }] },
    ],
    [
      "Feld mit unbekannter Art",
      { disabledKinds: [], extraFields: [{ ...laeufer, kinds: ["x"] }] },
    ],
    [
      "Katalogfeld statt eigenem Feld",
      { disabledKinds: [], extraFields: [{ ...laeufer, kind: "field" }] },
    ],
    [
      "ungültige Kennung",
      { disabledKinds: [], extraFields: [{ ...laeufer, id: "laeufer" }] },
    ],
    [
      "doppelte Kennung",
      { disabledKinds: [], extraFields: [laeufer, laeufer] },
    ],
    [
      "Auswahl ohne Werte",
      { disabledKinds: [], extraFields: [{ ...laeufer, type: "choice" }] },
    ],
    [
      "zu viele Felder",
      {
        disabledKinds: [],
        extraFields: Array.from({ length: EXTRA_FIELDS_MAX + 1 }, (_, i) => ({
          ...laeufer,
          id: `eigen-re-${i}`,
        })),
      },
    ],
  ])("weist ab: %s", (_name, raw) => {
    expect(() => assertFramePatientSettings(raw)).toThrow(ValidationError);
  });
});

describe("Konfiguration je Rahmeneinsatz", () => {
  it("bietet ohne Konfiguration alles an", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    expect(await readFramePatientSettings(db, op.id)).toEqual({
      disabledKinds: [],
      extraFields: [],
    });
  });

  it("speichert, liest und protokolliert die Konfiguration", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const settings = {
      disabledKinds: ["verzichtserklaerung"],
      extraFields: [laeufer],
    };
    await saveFramePatientSettings(db, {
      frameOperationId: op.id,
      settings,
      actor: "chef",
    });
    await saveFramePatientSettings(db, {
      frameOperationId: op.id,
      settings,
      actor: "chef",
    });
    expect(await readFramePatientSettings(db, op.id)).toEqual({
      disabledKinds: ["verzichtserklaerung"],
      extraFields: [
        { ...laeufer, kinds: ["kleines-protokoll", "patientenprotokoll"] },
      ],
    });
    const log = (await listLogEntries(db, op.id)).filter(
      (e) => e.kind === "patientenprotokoll-konfiguriert",
    );
    expect(log.map((e) => [e.actor, e.text])).toContainEqual([
      "chef",
      "Patientenprotokoll eingestellt: angeboten Einfaches Ereignis, Kleines Protokoll, Patientenprotokoll; ergänzte Felder: „Läufernummer“",
    ]);
  });

  it("gilt nur für den eigenen Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const other = await createFrameOperation(db, { name: "Fest" });
    await saveFramePatientSettings(db, {
      frameOperationId: op.id,
      settings: { disabledKinds: ["verzichtserklaerung"], extraFields: [] },
      actor: "chef",
    });
    expect(
      (await readFramePatientSettings(db, other.id)).disabledKinds,
    ).toEqual([]);
  });

  it("ändert einen abgeschlossenen Rahmeneinsatz nicht mehr", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now() WHERE id = $1",
      [op.id],
    );
    await expect(
      saveFramePatientSettings(db, {
        frameOperationId: op.id,
        settings: { disabledKinds: [], extraFields: [] },
        actor: "chef",
      }),
    ).rejects.toThrow(ValidationError);
  });
});
