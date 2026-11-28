import { describe, expect, it } from "vitest";
import { freshDb } from "@/test/db";
import { aJournalAndStrength } from "@/test/operation-fixture";
import {
  operationOfEntry,
  operationOfStation,
  operationOfStrengthReport,
} from "./operation-of";

describe("the Einsatz of an object", () => {
  it("is found from an ETB-Eintrag, a Stelle and a Stärkemeldung", async () => {
    const db = await freshDb();
    const f = await aJournalAndStrength(db);
    expect(await operationOfEntry(f.entryId)(db)).toBe(f.operationId);
    expect(await operationOfStation(f.stationId)(db)).toBe(f.operationId);
    expect(await operationOfStrengthReport(f.reportId)(db)).toBe(f.operationId);
  });

  it("is null for an unknown or malformed ID", async () => {
    const db = await freshDb();
    for (const of of [
      operationOfEntry,
      operationOfStation,
      operationOfStrengthReport,
    ]) {
      expect(await of("00000000-0000-0000-0000-000000000099")(db)).toBeNull();
      expect(await of("kein-uuid")(db)).toBeNull();
      expect(await of(7 as unknown as string)(db)).toBeNull();
    }
  });
});
