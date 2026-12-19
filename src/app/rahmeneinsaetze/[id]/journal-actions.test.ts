import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

// IO-/Trust-Grenzen faken, damit die echte Action-Logik unverändert läuft.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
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

import type { ActionResult } from "@/app/action-result";
import type { EntryContent } from "@/journal/entry-route";
import { createArchive, getArchiveInfo } from "@/server/archive/archives";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import {
  FRAME_OPERATION_CLOSED,
  FRAME_OPERATION_PLANNED,
  insertFrameOperation,
} from "@/server/frame-operations/frame-operations";
import { endAssignment } from "@/server/helfer/assignments";
import { createIncident } from "@/server/incidents/incidents";
import { listEntries, listIncidentEntries } from "@/server/journal/journal";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import {
  type Bad,
  type BadCall,
  INVALID_ID,
  NOT_A_UUID,
  rejects,
  text,
  tooLong,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import {
  aJournalAndStrength,
  ENTRY,
  type Fixture,
  type JournalAndStrength,
} from "@/test/frame-operation-fixture";
import { liveEventsFor } from "@/test/live-events";
import { aLeadAccount } from "@/test/patient-device";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./journal-actions";

const {
  addJournalEntryAction,
  addQueuedEntryAction,
  annulEntryAction,
  correctEntryAction,
} = actions;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};
const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
});

expectEveryActionRequiresLogin(actions, { actAs });

expectBadCallsRejected(
  actions,
  {
    addJournalEntryAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        addJournalEntryAction(NOT_A_UUID, ENTRY),
      ),
      ...entryContentCalls((f, content) =>
        addJournalEntryAction(f.frameOperationId, content),
      ),
      ...deviceCalls((f, device) =>
        addJournalEntryAction(f.frameOperationId, ENTRY, device),
      ),
    ],
    addQueuedEntryAction: [
      rejects("no target", INVALID_ID, () =>
        addQueuedEntryAction(null as Bad, ENTRY, NO_DEVICE),
      ),
      rejects("an unknown kind of target", INVALID_ID, (f) =>
        addQueuedEntryAction(
          { kind: "abschnitt", id: f.frameOperationId } as Bad,
          ENTRY,
          NO_DEVICE,
        ),
      ),
      rejects("a non-UUID Einsatz-ID", "Einsatz nicht gefunden.", () =>
        addQueuedEntryAction(
          { kind: "einsatz", id: NOT_A_UUID },
          ENTRY,
          NO_DEVICE,
        ),
      ),
      ...entryContentCalls((f, content) =>
        addQueuedEntryAction(
          { kind: "rahmeneinsatz", id: f.frameOperationId },
          content,
          NO_DEVICE,
        ),
      ),
    ],
    correctEntryAction: [
      rejects("a non-UUID Eintrag-ID", INVALID_ID, () =>
        correctEntryAction(NOT_A_UUID, ENTRY),
      ),
      ...entryContentCalls((f, content) =>
        correctEntryAction(f.entryId, content),
      ),
    ],
    annulEntryAction: [
      rejects("a non-UUID Eintrag-ID", INVALID_ID, () =>
        annulEntryAction(NOT_A_UUID),
      ),
      rejects("an Eintrag-ID as a number", INVALID_ID, () =>
        annulEntryAction(7 as Bad),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    addJournalEntryAction: "takes only the Rahmeneinsatz-ID",
    // Nimmt eine Rahmeneinsatz- oder eine Einsatz-ID, nie beide.
    addQueuedEntryAction: "takes only the Rahmeneinsatz-ID",
    correctEntryAction: "takes no Rahmeneinsatz-ID",
    annulEntryAction: "takes no Rahmeneinsatz-ID",
  },
  { db, actAs },
);

describe("journal actions", () => {
  it("adds a manual entry with Von, An and Weg and tells the Führungsansichten once", async () => {
    state.token = await signInAs(db(), "anna");
    const op = await aFrameOperation();

    const { events } = await liveEventsFor(op.id, async () => {
      expect(
        await addJournalEntryAction(op.id, {
          text: "Deich hält",
          sender: "UHSt 2",
          recipient: "EAL",
          channel: "Funk",
        }),
      ).toEqual({});
    });

    expect(await listEntries(db(), op.id)).toEqual([
      expect.objectContaining({
        text: "Deich hält",
        type: "manuell",
        author: "anna",
        sender: "UHSt 2",
        recipient: "EAL",
        channel: "Funk",
      }),
    ]);
    expect(events).toBe(1);
  });

  it("names a Helfer in the Führung as „Lea Lang (STM)“, not by its username", async () => {
    const op = await aFrameOperation();
    const lead = await aLeadAccount(db(), op.id, "fuehrungsassistenz");
    await db().query(
      `UPDATE organizational_units SET abbreviation = 'STM'
        WHERE id = (SELECT organizational_unit_id FROM users WHERE id = $1)`,
      [lead.userId],
    );
    state.token = lead.token;

    expect(
      await addJournalEntryAction(op.id, ENTRY, {
        id: randomUUID(),
        recordedAt: null,
        author: "Lea Lang (STM)",
      }),
    ).toEqual({});

    expect(await listEntries(db(), op.id)).toEqual([
      expect.objectContaining({ author: "Lea Lang (STM)" }),
    ]);
  });

  it("takes an entry written offline once, with the time it was recorded", async () => {
    state.token = await signInAs(db(), "anna");
    const op = await aFrameOperation();
    const recordedAt = new Date(Date.now() - 10 * 60 * 1000);
    const device = {
      id: randomUUID(),
      recordedAt: recordedAt.toISOString(),
      author: "anna",
    };

    expect(await addJournalEntryAction(op.id, ENTRY, device)).toEqual({});
    expect(await addJournalEntryAction(op.id, ENTRY, device)).toEqual({});

    expect(await listEntries(db(), op.id)).toEqual([
      expect.objectContaining({ author: "anna", recordedAt }),
    ]);
  });

  it("refuses an offline entry written under another name", async () => {
    state.token = await signInAs(db(), "bernd");
    const op = await aFrameOperation();

    expect(
      await addJournalEntryAction(op.id, ENTRY, {
        id: randomUUID(),
        recordedAt: new Date().toISOString(),
        author: "anna",
      }),
    ).toEqual({
      error:
        "Der Eintrag wurde offline von anna geschrieben. Zum Nachtragen als anna anmelden.",
    });
    expect(await listEntries(db(), op.id)).toEqual([]);
  });

  it("corrects Von, An and Weg of an entry and tells the Führungsansichten once", async () => {
    state.token = await signInAs(db(), "bernd");
    const op = await aFrameOperation();
    await addJournalEntryAction(op.id, {
      text: "Deich hält",
      sender: "UHSt 2",
      recipient: "EAL",
      channel: "Funk",
    });
    const [entry] = await listEntries(db(), op.id);

    const { events } = await liveEventsFor(op.id, async () => {
      expect(
        await correctEntryAction(entry.id, {
          text: "Deich hält",
          sender: "EAL",
          recipient: "UHSt 2",
          channel: "Telefon",
        }),
      ).toEqual({});
    });

    expect(await listEntries(db(), op.id)).toEqual([
      expect.objectContaining({
        text: "Deich hält",
        sender: "EAL",
        recipient: "UHSt 2",
        channel: "Telefon",
        revisions: [expect.objectContaining({ channel: "Funk" })],
      }),
    ]);
    expect(events).toBe(1);
  });

  it("annuls an entry in the name of the signed-in user", async () => {
    state.token = await signInAs(db(), "bernd");
    const op = await aFrameOperation();
    await addJournalEntryAction(op.id, {
      text: "Deich hält",
      sender: null,
      recipient: null,
      channel: null,
    });
    const [entry] = await listEntries(db(), op.id);

    expect(await annulEntryAction(entry.id)).toEqual({});

    expect(await listEntries(db(), op.id)).toEqual([
      expect.objectContaining({
        state: "annulliert",
        author: entry.author,
        annulledBy: "bernd",
      }),
    ]);
  });
});

const CONTENT: EntryContent = {
  text: "Pegel steigt",
  sender: "EAL",
  recipient: "UHSt 2",
  channel: "Telefon",
};

/** Beide Wege, einen Eintrag zu schreiben: anlegen und korrigieren. */
const writes: [
  string,
  (o: JournalAndStrength, content: Bad) => Promise<ActionResult>,
][] = [
  [
    "a new entry",
    (o, content) => addJournalEntryAction(o.frameOperationId, content),
  ],
  ["a correction", (o, content) => correctEntryAction(o.entryId, content)],
];

describe.each(writes)("%s with the longest texts allowed", (_, call) => {
  beforeEach(() => actAs("fuehrung"));

  it("stores a text of 10,000 characters, trimmed of surrounding blanks", async () => {
    const o = await aJournalAndStrength(db());
    const longest = text(10_000);

    const result = await call(o, { ...CONTENT, text: `  ${longest}\n` });

    expect(result).toEqual({});
    expect(await listEntries(db(), o.frameOperationId)).toContainEqual(
      expect.objectContaining({ text: longest }),
    );
  });

  it("stores Von, An and Weg of 200 characters each, trimmed", async () => {
    const o = await aJournalAndStrength(db());
    const value = text(200);

    const result = await call(o, {
      text: "Pegel steigt",
      sender: ` ${value} `,
      recipient: value,
      channel: value,
    });

    expect(result).toEqual({});
    expect(await listEntries(db(), o.frameOperationId)).toContainEqual(
      expect.objectContaining({
        sender: value,
        recipient: value,
        channel: value,
      }),
    );
  });
});

/** Falsche Gerätedaten eines offline erfassten Eintrags. */
function deviceCalls(
  action: (f: Fixture, device: Bad) => Promise<unknown>,
): BadCall[] {
  const device = { id: randomUUID(), recordedAt: null, author: "x" };
  return [
    rejects("device data as text", "Ungültige Gerätedaten.", (f) =>
      action(f, "offline"),
    ),
    rejects("a non-UUID device key", INVALID_ID, (f) =>
      action(f, { ...device, id: NOT_A_UUID }),
    ),
    rejects(
      "a recorded time that is no time",
      "Ungültige Erfassungszeit.",
      (f) => action(f, { ...device, recordedAt: "gestern" }),
    ),
    rejects("a recorded time as a number", "Ungültige Erfassungszeit.", (f) =>
      action(f, { ...device, recordedAt: 7 }),
    ),
  ];
}

function entryContentCalls(
  action: (f: Fixture, content: Bad) => Promise<unknown>,
): BadCall[] {
  return [
    rejects("content of null", "Ungültiger ETB-Eintrag.", (f) =>
      action(f, null),
    ),
    rejects("content as text", "Ungültiger ETB-Eintrag.", (f) =>
      action(f, "Pegel steigt"),
    ),
    rejects("a text as a number", "Der Text muss Text sein.", (f) =>
      action(f, { ...ENTRY, text: 7 }),
    ),
    rejects("a text of 10,001", tooLong("Der Text", "10.000"), (f) =>
      action(f, { ...ENTRY, text: text(10_001) }),
    ),
    rejects("a Von as a number", "Von muss Text sein.", (f) =>
      action(f, { ...ENTRY, sender: 7 }),
    ),
    rejects("a Von of 201", tooLong("Von", "200"), (f) =>
      action(f, { ...ENTRY, sender: text(201) }),
    ),
    rejects("an An as a number", "An muss Text sein.", (f) =>
      action(f, { ...ENTRY, recipient: 7 }),
    ),
    rejects("an An of 201", tooLong("An", "200"), (f) =>
      action(f, { ...ENTRY, recipient: text(201) }),
    ),
    rejects("a Weg as a number", "Der Weg muss Text sein.", (f) =>
      action(f, { ...ENTRY, channel: 7 }),
    ),
    rejects("a Weg of 201", tooLong("Der Weg", "200"), (f) =>
      action(f, { ...ENTRY, channel: text(201) }),
    ),
  ];
}

/** Ohne Gerätedaten: Die prüfen `deviceCalls` an den beiden Zielen. */
const NO_DEVICE = undefined as Bad;

function aFrameOperation() {
  return insertFrameOperation(db(), { name: "Cyclassics", description: null });
}

describe("addQueuedEntryAction", () => {
  const anna = (recordedAt: Date) => ({
    id: randomUUID(),
    recordedAt: recordedAt.toISOString(),
    author: "anna",
  });

  it("puts an entry into the ETB of the Rahmeneinsatz it was written for", async () => {
    state.token = await signInAs(db(), "anna");
    const op = await aFrameOperation();

    expect(
      await addQueuedEntryAction(
        { kind: "rahmeneinsatz", id: op.id },
        ENTRY,
        anna(new Date()),
      ),
    ).toEqual({});

    expect(await listEntries(db(), op.id)).toEqual([
      expect.objectContaining({ text: ENTRY.text, author: "anna" }),
    ]);
  });

  it("puts an entry into the ETB of the Einsatz it was written for, also after the Rahmeneinsatz changed", async () => {
    state.token = await signInAs(db(), "anna");
    const op = await aFrameOperation();
    const incident = await createIncident(db(), {
      frameOperationId: op.id,
      title: "Gestürzte Person",
      actor: "anna",
    });

    expect(
      await addQueuedEntryAction(
        { kind: "einsatz", id: incident.id },
        ENTRY,
        anna(new Date()),
      ),
    ).toEqual({});

    expect(await listIncidentEntries(db(), incident.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: ENTRY.text, author: "anna" }),
      ]),
    );
    expect(
      (await listEntries(db(), op.id)).filter((e) => e.text === ENTRY.text),
    ).toEqual([]);
  });
});

describe("addJournalEntryAction after the close (Nachtrag nach Abschluss)", () => {
  /** Eine Führungsassistenz „Lea Lang (STM)“ in einem laufenden Rahmeneinsatz. */
  async function withAssistant() {
    const op = await aFrameOperation();
    const lead = await aLeadAccount(db(), op.id, "fuehrungsassistenz");
    await db().query(
      `UPDATE organizational_units SET abbreviation = 'STM'
        WHERE id = (SELECT organizational_unit_id FROM users WHERE id = $1)`,
      [lead.userId],
    );
    state.token = lead.token;
    return { op, lead };
  }
  const offline = (recordedAt: Date) => ({
    id: randomUUID(),
    recordedAt: recordedAt.toISOString(),
    author: "Lea Lang (STM)",
  });

  it("takes an entry recorded offline before the close from the Führung until then, and archives again", async () => {
    const { op } = await withAssistant();
    const recordedAt = new Date();
    await closeFrameOperation(db(), op.id, "chef");
    await createArchive(db(), op.id, "chef");

    expect(
      await addJournalEntryAction(op.id, ENTRY, offline(recordedAt)),
    ).toEqual({});

    expect((await listEntries(db(), op.id)).at(-1)).toEqual(
      expect.objectContaining({ author: "Lea Lang (STM)", afterClose: true }),
    );
    expect(await getArchiveInfo(db(), op.id)).toMatchObject({
      version: 2,
      outdated: false,
    });
  });

  it("refuses an entry written after the close, and one without a device", async () => {
    const { op } = await withAssistant();
    await closeFrameOperation(db(), op.id, "chef");

    expect(await addJournalEntryAction(op.id, ENTRY)).toEqual({
      error: FRAME_OPERATION_CLOSED,
    });
    expect(
      await addJournalEntryAction(op.id, ENTRY, offline(new Date())),
    ).toEqual({ error: FRAME_OPERATION_CLOSED });
    expect(await listEntries(db(), op.id)).toEqual([
      expect.objectContaining({ type: "rahmeneinsatz-geschlossen" }),
    ]);
  });

  it("sends away whoever left the Führung before the close", async () => {
    const { op, lead } = await withAssistant();
    const recordedAt = new Date();
    await endAssignment(db(), op.id, lead.userId, "chef");
    await closeFrameOperation(db(), op.id, "chef");

    await expect(
      addJournalEntryAction(op.id, ENTRY, offline(recordedAt)),
    ).rejects.toMatchObject({ redirectTo: "/h" });
  });
});

describe("addJournalEntryAction in a Rahmeneinsatz in Vorbereitung", () => {
  const planned = () =>
    insertFrameOperation(db(), {
      name: "Weihnachtsmarkt",
      description: null,
      status: "planned",
    });

  it("is refused, and the ETB stays empty", async () => {
    await actAs("fuehrung");
    const op = await planned();

    expect(await addJournalEntryAction(op.id, ENTRY)).toEqual({
      error: FRAME_OPERATION_PLANNED,
    });
    expect(await listEntries(db(), op.id)).toEqual([]);
  });
});
