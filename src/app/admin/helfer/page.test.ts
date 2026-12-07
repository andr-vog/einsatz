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

import { createHelfer } from "@/server/helfer/helfer";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLead } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import HelferPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresLead(HelferPage, { actAs });

describe("HelferPage", () => {
  const panel = async () => {
    const page = (await HelferPage()) as {
      props: { children: { props: { children: unknown[] } } };
    };
    return (
      page.props.children.props.children.find(
        (child) =>
          (child as { props?: { helfer?: unknown } })?.props?.helfer !==
          undefined,
      ) as {
        props: {
          helfer: { displayName: string; invitationUntil: string | null }[];
          units: { abbreviation: string }[];
        };
      }
    ).props;
  };

  it("lists the Helfer and the units with a Kürzel for the Führung", async () => {
    const unit = await createOrganizationalUnit(
      db,
      { name: "OV Steinheim", kind: "ortsverein", abbreviation: "STM" },
      "admin",
    );
    await createOrganizationalUnit(db, { name: "SEG", kind: "seg" }, "admin");
    await createHelfer(
      db,
      {
        firstName: "Vico",
        lastName: "Vogelgesang",
        organizationalUnitId: unit.id,
        email: null,
      },
      "admin",
    );
    await actAs("fuehrung");
    const props = await panel();
    expect(props.helfer).toMatchObject([
      { displayName: "Vico Vogelgesang (STM)", invitationUntil: null },
    ]);
    expect(props.units.map((u) => u.abbreviation)).toEqual(["STM"]);
  });
});

/** Alle `href` im Elementbaum der Seite (ohne zu rendern). */
function hrefsIn(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(hrefsIn);
  if (!node || typeof node !== "object") return [];
  const props = (node as { props?: { href?: unknown; children?: unknown } })
    .props;
  if (!props) return [];
  return [
    ...(typeof props.href === "string" ? [props.href] : []),
    ...hrefsIn(props.children),
  ];
}

describe("HelferPage links", () => {
  it("points an admin to the Nutzerverwaltung, not the Führung", async () => {
    await actAs("admin");
    expect(hrefsIn(await HelferPage())).toContain("/admin/users");
    await actAs("fuehrung");
    expect(hrefsIn(await HelferPage())).not.toContain("/admin/users");
  });
});
