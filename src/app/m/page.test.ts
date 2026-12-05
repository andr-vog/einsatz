import type { ReactElement } from "react";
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
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { MobileFrameOperationList } from "@/mobile/MobileFrameOperationList";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageForEinsatzleiterMobil } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import MobilePage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageForEinsatzleiterMobil(MobilePage, { actAs });

describe("mobile start page", () => {
  it("lists the running Rahmeneinsätze", async () => {
    await insertFrameOperation(db, { name: "Stadtlauf", description: null });
    await insertFrameOperation(db, {
      name: "Fest",
      description: null,
      status: "planned",
    });
    await actAs("einsatzleiter_mobil");

    const page = (await MobilePage()) as ReactElement<{
      children: ReactElement[];
    }>;
    const list = page.props.children.find(
      (child) => child.type === MobileFrameOperationList,
    ) as ReactElement<{ frameOperations: { name: string }[] }>;

    expect(list.props.frameOperations.map((o) => o.name)).toEqual([
      "Stadtlauf",
    ]);
  });
});
