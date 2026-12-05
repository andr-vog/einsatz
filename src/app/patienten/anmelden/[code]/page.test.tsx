import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));

import type { ComponentProps, ReactElement } from "react";
import { PatientSignIn } from "@/patient-records/DevicePages";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { createUhsCode } from "@/server/patient-records/patient-devices";
import { freshDb } from "@/test/db";
import { expectPageRequiresPatientCode } from "@/test/page-checks";
import { aUhs } from "@/test/patient-device";
import Page from "./page";

beforeEach(async () => {
  state.db = await freshDb();
});

expectPageRequiresPatientCode(Page);

describe("PatientenAnmeldenPage", () => {
  it("names UHS and Rahmeneinsatz of a valid code and signs in only on request", async () => {
    const db = state.db as Db;
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const stationId = await aUhs(db, op.id);
    const { code } = await createUhsCode(db, { stationId, actor: "chef" });

    const shown = (await Page({
      params: Promise.resolve({ code }),
    })) as ReactElement<ComponentProps<typeof PatientSignIn>>;

    expect(shown.type).toBe(PatientSignIn);
    expect(shown.props).toMatchObject({
      kind: "uhs",
      stationName: "UHS 1",
      frameOperationName: "Stadtlauf",
    });
    const { rows } = await db.query("SELECT session_hash FROM patient_devices");
    expect(rows[0].session_hash).toBeNull();
  });
});
