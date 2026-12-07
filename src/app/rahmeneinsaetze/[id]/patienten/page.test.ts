import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  keys: undefined as unknown,
  token: undefined as string | undefined,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("@/server/patient-records/patient-db", () => ({
  getPatientDb: () => state.db,
  patientRecordsEnabled: () => true,
}));
vi.mock("@/server/patient-records/key-store", async (original) => ({
  ...(await original<object>()),
  patientKeyStore: () => state.keys,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));

import type { ComponentProps, ReactElement } from "react";
import {
  PatientSecondFactorRequired,
  PatientSecondFactorStepUp,
} from "@/patient-records/DevicePages";
import type { PatientOverview } from "@/patient-records/PatientOverview";
import { assignMember } from "@/server/auth/frame-operation-members";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { announceRecord } from "@/server/patient-records/announcements";
import {
  findPatientDevice,
  type PatientDevice,
} from "@/server/patient-records/patient-devices";
import { createRecordArchives } from "@/server/patient-records/record-archives";
import { createRecord } from "@/server/patient-records/records";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import {
  aHelperDevice,
  aLeadAccount,
  aUhs,
  signInUhsDevice,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import { signIn, signInWithSecondFactor } from "@/test/sign-in";
import type { UhsBoard } from "@/uhs/UhsBoard";
import Page from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous"
      ? undefined
      : await signInWithSecondFactor(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  state.keys = testKeyStore();
});

expectPageRequiresLogin(Page, {
  actAs,
  props: () => ({ params: Promise.resolve({ id: randomUUID() }) }),
  refuses: ["mitarbeit"],
});

/** Die Tafeln je UHS, wie die Seite sie in Überschrift und Tafel rendert. */
function boardsOf(props: ComponentProps<typeof PatientOverview>) {
  const boards = props.uhsBoards as ReactElement<{
    children: [ReactElement, ReactElement<ComponentProps<typeof UhsBoard>>];
  }>[];
  return boards.map((b) => b.props.children[1]);
}

const visit = async (id: string) =>
  (await Page({ params: Promise.resolve({ id }) })) as {
    props: ComponentProps<typeof PatientOverview>;
  };

async function aFrameOperationWithRecord() {
  const op = await createFrameOperation(db, { name: "Stadtlauf" });
  const stationId = await aUhs(db, op.id);
  const token = await signInUhsDevice(db, stationId);
  await aHelperDevice(db, op.id);
  const device = (await findPatientDevice(db, token)) as PatientDevice;
  await createRecord(testPatientContext(db, state.keys as never), device, {
    kind: "patientenprotokoll",
  });
  return { op, stationId };
}

describe("Patientenprotokolle of a Rahmeneinsatz", () => {
  it("shows the Führung the records and the devices per UHS", async () => {
    await actAs("fuehrung");
    const { op } = await aFrameOperationWithRecord();

    const { props } = await visit(op.id);

    expect(props).toMatchObject({
      frameOperationName: "Stadtlauf",
      canRead: true,
      records: [{ number: 1, holder: "UHS 1", status: "offen" }],
    });
    expect(props.devices?.stations).toMatchObject([
      { name: "UHS 1", devices: [{ label: "UHS-Gerät 1" }] },
    ]);
    expect(props.settings?.settings).toEqual({
      disabledKinds: [],
      extraFields: [],
    });
  });

  it("shows an admin only the list while the Rahmeneinsatz runs", async () => {
    await actAs("admin");
    const { op } = await aFrameOperationWithRecord();

    const { props } = await visit(op.id);

    expect(props.canRead).toBe(false);
    expect(props.records).toHaveLength(1);
    expect(props.devices).not.toBeNull();
  });

  it("lets an assigned Mitarbeit read, without the devices", async () => {
    await actAs("mitarbeit");
    const { op } = await aFrameOperationWithRecord();
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, op.id, me?.id as string, "chef");

    const { props } = await visit(op.id);

    expect(props.canRead).toBe(true);
    expect(props.devices).toBeNull();
    expect(props.settings).toBeNull();
    const [board] = boardsOf(props);
    expect(board.props.records).toMatchObject([{ number: 1 }]);
    expect(board.props.manage).toBeUndefined();
    expect(board.props.onPlace).toBeUndefined();
  });

  it("lets the Führung from the Einteilung read like Mitarbeit, after the second factor", async () => {
    const { op } = await aFrameOperationWithRecord();
    state.token = (
      await aLeadAccount(db, op.id, "fuehrungsassistenz", {
        secondFactor: true,
      })
    ).token;

    const { props } = await visit(op.id);

    expect(props.canRead).toBe(true);
    expect(props.devices).toBeNull();
    expect(boardsOf(props)[0].props.manage).toBeUndefined();
  });

  it("asks the Führung from the Einteilung for the second factor without a new login", async () => {
    const { op } = await aFrameOperationWithRecord();
    state.token = (await aLeadAccount(db, op.id)).token;

    const page = (await visit(op.id)) as unknown as {
      type: unknown;
      props: { onTotp: unknown; back: string };
    };

    expect(page.type).toBe(PatientSecondFactorStepUp);
    expect(page.props.back).toBe(`/rahmeneinsaetze/${op.id}`);
    expect(page.props.onTotp).toEqual(expect.any(Function));
  });

  it("shows the Führung each UHS's Belegungstafel to read, with managing its sections", async () => {
    await actAs("fuehrung");
    const { op } = await aFrameOperationWithRecord();

    const [board] = boardsOf((await visit(op.id)).props);

    expect(board.props.records).toMatchObject([{ number: 1, sectionId: null }]);
    expect(board.props.sections).toHaveLength(5);
    expect(board.props.hrefBase).toBe(`/rahmeneinsaetze/${op.id}/patienten/`);
    expect(board.props.onPlace).toBeUndefined();
    expect(board.props.manage).toBeDefined();
  });

  it("shows the Führung the patients announced at each UHS", async () => {
    await actAs("fuehrung");
    const { op, stationId } = await aFrameOperationWithRecord();
    const helper = await aHelperDevice(db, op.id);
    const ctx = testPatientContext(db, state.keys as never);
    const { id } = await createRecord(ctx, helper, {
      kind: "einfaches-ereignis",
    });
    await announceRecord(ctx, helper, id, { stationId, minutes: 10 });

    const [board] = boardsOf((await visit(op.id)).props);

    expect(board.props.announced).toMatchObject([
      {
        label: "P 2",
        detail: "Einfaches Ereignis",
        source: helper.vehicle?.callSign,
      },
    ]);
    expect(board.props.onFinishHandover).toBeUndefined();
  });

  it("offers the Führung no Ablage while the Rahmeneinsatz runs", async () => {
    await actAs("fuehrung");
    const { op } = await aFrameOperationWithRecord();

    expect((await visit(op.id)).props.ablage).toBeNull();
  });

  it("offers admin and Führung the PDF/A after the end, with checksums and what is missing", async () => {
    await actAs("admin");
    const { op } = await aFrameOperationWithRecord();
    await closeFrameOperation(db, op.id, "chef");

    const before = (await visit(op.id)).props;
    expect(before.ablage).toMatchObject({
      archives: [],
      missing: 1,
      zipHref: `/rahmeneinsaetze/${op.id}/patienten/ablage`,
    });
    expect(before.devices).toBeNull();
    expect(before.settings).toBeNull();

    await createRecordArchives(
      testPatientContext(db, state.keys as never),
      op.id,
      "chef",
    );
    const { ablage } = (await visit(op.id)).props;
    expect(ablage).toMatchObject({
      missing: 0,
      archives: [
        {
          number: 1,
          href: `/rahmeneinsaetze/${op.id}/patienten/1/pdf`,
          sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
        },
      ],
    });
  });

  it("is not found for an unknown Rahmeneinsatz", async () => {
    await actAs("fuehrung");

    await expect(visit(randomUUID())).rejects.toMatchObject({ notFound: true });
  });

  it("shows a session without second factor nothing", async () => {
    const { op } = await aFrameOperationWithRecord();
    state.token = await signIn(db, "fuehrung");

    expect(
      (
        (await Page({ params: Promise.resolve({ id: op.id }) })) as {
          type: unknown;
        }
      ).type,
    ).toBe(PatientSecondFactorRequired);
  });
});
