import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { checkTestFiles, repositoryFiles } from "./test-files";

/** Checks a tree given as path → content; a file absent from it does not exist. */
function check(tree: Record<string, string>): string[] {
  return checkTestFiles(Object.keys(tree), (file) => tree[file]);
}

describe("the repository", () => {
  it("keeps the rule: every test file pairs with its source, and every entry point runs its checks", () => {
    const files = repositoryFiles(process.cwd());

    expect(checkTestFiles(files, (file) => readFileSync(file, "utf8"))).toEqual(
      [],
    );
  });
});

describe("repositoryFiles", () => {
  it("lists the tracked files and the new ones not yet added, by their real names, but no ignored or deleted file", () => {
    const dir = mkdtempSync(join(tmpdir(), "einsatz-repo-"));
    onTestFinished(() => rmSync(dir, { recursive: true }));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: dir });
    git("init", "--quiet");
    for (const file of [
      ".gitignore",
      "tracked.ts",
      "deleted.ts",
      "new.ts",
      "übung.ts",
    ]) {
      writeFileSync(
        join(dir, file),
        file === ".gitignore" ? "ignored.ts\n" : "",
      );
    }
    writeFileSync(join(dir, "ignored.ts"), "");
    git("add", ".gitignore", "tracked.ts", "deleted.ts");
    rmSync(join(dir, "deleted.ts"));

    expect(repositoryFiles(dir).toSorted()).toEqual([
      ".gitignore",
      "new.ts",
      "tracked.ts",
      "übung.ts",
    ]);
  });
});

describe("checkTestFiles: one test file per source file", () => {
  it("moves a topic test file into the test file of its source", () => {
    expect(
      check({
        "src/map/Foo.tsx": "",
        "src/map/Foo.bar.test.tsx": "",
      }),
    ).toEqual([
      "src/map/Foo.bar.test.tsx: no source file Foo.bar.ts or Foo.bar.tsx beside it - move each test into the test file of the source file whose behaviour it tests, such as src/map/Foo.test.tsx for src/map/Foo.tsx",
    ]);
  });

  it("names the existing test file of the source to move into", () => {
    expect(
      check({
        "src/map/Panel.tsx": "",
        "src/map/Panel.test.ts": "",
        "src/map/Panel.redirect.test.tsx": "",
      }),
    ).toEqual([
      "src/map/Panel.redirect.test.tsx: no source file Panel.redirect.ts or Panel.redirect.tsx beside it - move each test into the test file of the source file whose behaviour it tests, such as src/map/Panel.test.ts for src/map/Panel.tsx",
    ]);
  });

  it("names the test file to move into at the repository root", () => {
    expect(
      check({
        "next.config.ts": "",
        "next.config.test.ts": "",
        "next.config.headers.test.ts": "",
      }),
    ).toEqual([
      "next.config.headers.test.ts: no source file next.config.headers.ts or next.config.headers.tsx beside it - move each test into the test file of the source file whose behaviour it tests, such as next.config.test.ts for next.config.ts",
    ]);
  });

  it("refuses a test file with no source of any shorter name", () => {
    expect(check({ "src/journal/flows.test.ts": "" })).toEqual([
      "src/journal/flows.test.ts: no source file flows.ts or flows.tsx beside it - move each test into the test file of the source file whose behaviour it tests",
    ]);
  });

  it("accepts a test file beside its source, whatever the two extensions", () => {
    expect(
      check({
        "src/map/Panel.tsx": "",
        "src/map/Panel.test.ts": "",
        "next.config.ts": "",
        "next.config.test.ts": "",
        "changes/x/compare.mjs": "",
        "changes/x/compare.test.mjs": "",
      }),
    ).toEqual([]);
  });

  it("refuses two test files for one source", () => {
    expect(
      check({
        "src/map/Foo.tsx": "",
        "src/map/Foo.test.ts": "",
        "src/map/Foo.test.tsx": "",
      }),
    ).toEqual([
      "src/map/Foo.tsx: two test files, src/map/Foo.test.ts and src/map/Foo.test.tsx - merge src/map/Foo.test.ts into src/map/Foo.test.tsx",
    ]);
  });
});

const USE_SERVER = '"use server";\nexport async function a() {}';
const ACTION_CHECKS = "src/test/action-checks.ts";
const ROUTE_CHECKS = "src/test/route-checks.ts";
const PAGE_CHECKS = "src/test/page-checks.ts";

describe("checkTestFiles: server action modules", () => {
  it("requires a test file", () => {
    expect(check({ "src/app/x/actions.ts": USE_SERVER })).toEqual([
      `src/app/x/actions.ts: no test file - create src/app/x/actions.test.ts calling expectEveryActionRequiresLogin and expectBadCallsRejected (${ACTION_CHECKS})`,
    ]);
  });

  it("requires the login and bad-call checks", () => {
    expect(
      check({
        "src/app/x/actions.ts": USE_SERVER,
        "src/app/x/actions.test.ts":
          "import { expectBadCallsRejected } from '@/test/action-checks';\nexpectEveryActionRequiresLogin(actions, { actAs });",
      }),
    ).toEqual([
      `src/app/x/actions.ts: its test file src/app/x/actions.test.ts does not call expectBadCallsRejected (${ACTION_CHECKS})`,
    ]);
  });

  it("requires the check of foreign objects under rahmeneinsaetze/[id]/", () => {
    expect(
      check({
        "src/app/rahmeneinsaetze/[id]/actions.ts": USE_SERVER,
        "src/app/rahmeneinsaetze/[id]/actions.test.ts":
          "expectEveryActionRequiresLogin(a);\nexpectBadCallsRejected(a);",
      }),
    ).toEqual([
      `src/app/rahmeneinsaetze/[id]/actions.ts: its test file src/app/rahmeneinsaetze/[id]/actions.test.ts does not call expectForeignObjectsRejected (${ACTION_CHECKS})`,
    ]);
  });

  it("finds the directive behind comments, and leaves other modules alone", () => {
    expect(
      check({
        "src/app/x/commented.ts": `// Aktionen\n${USE_SERVER}`,
        "src/app/x/late.ts": 'import x from "y";\n"use server";',
        "src/app/x/Form.tsx": '"use client";',
        "src/server/actions.ts": USE_SERVER,
        "src/app/x/notes.md": USE_SERVER,
        "src/app/x/helper.ts": "",
        "src/app/x/helper.test.ts": USE_SERVER,
      }),
    ).toEqual([
      `src/app/x/commented.ts: no test file - create src/app/x/commented.test.ts calling expectEveryActionRequiresLogin and expectBadCallsRejected (${ACTION_CHECKS})`,
    ]);
  });
});

describe("checkTestFiles: route handlers", () => {
  it("requires a test file", () => {
    expect(
      check({ "src/app/x/route.ts": "export async function GET() {}" }),
    ).toEqual([
      `src/app/x/route.ts: no test file - create src/app/x/route.test.ts calling expectRouteRequiresLogin (${ROUTE_CHECKS})`,
    ]);
  });

  it("requires the token check under view/, not the login", () => {
    expect(
      check({
        "src/app/view/[token]/geocode/route.ts":
          "export async function GET() {}",
        "src/app/view/[token]/geocode/route.test.ts":
          "expectRouteRequiresLogin(route, {});",
      }),
    ).toEqual([
      `src/app/view/[token]/geocode/route.ts: its test file src/app/view/[token]/geocode/route.test.ts does not call expectRouteRequiresToken (${ROUTE_CHECKS})`,
    ]);
  });

  it("requires the non-UUID check for an object id in the path", () => {
    expect(
      check({
        "src/app/view/[token]/overlays/[overlayId]/route.ts":
          "export async function GET() {}",
        "src/app/view/[token]/overlays/[overlayId]/route.test.ts":
          "expectRouteRequiresToken(route, {});",
      }),
    ).toEqual([
      `src/app/view/[token]/overlays/[overlayId]/route.ts: its test file src/app/view/[token]/overlays/[overlayId]/route.test.ts does not call expectNonUuidObjectIdRefused (${ROUTE_CHECKS})`,
    ]);
  });

  it("requires the upload rules for POST and PUT under rahmeneinsaetze/", () => {
    expect(
      check({
        "src/app/rahmeneinsaetze/[id]/kml/route.ts":
          "export async function POST() {}",
        "src/app/rahmeneinsaetze/[id]/kml/route.test.ts":
          "expectRouteRequiresLogin(route, {});",
        "src/app/rahmeneinsaetze/[id]/up/route.ts":
          "export const PUT = handle;",
        "src/app/rahmeneinsaetze/[id]/up/route.test.ts":
          "expectRouteRequiresLogin(route, {});",
        "src/app/rahmeneinsaetze/[id]/sync/route.ts":
          "export function POST() {}",
        "src/app/rahmeneinsaetze/[id]/sync/route.test.ts":
          "expectRouteRequiresLogin(route, {});",
        "src/app/rahmeneinsaetze/[id]/alias/route.ts":
          "export { handle as PUT };",
        "src/app/rahmeneinsaetze/[id]/alias/route.test.ts":
          "expectRouteRequiresLogin(route, {});",
        "src/app/rahmeneinsaetze/[id]/events/route.ts":
          "export async function GET() {}",
        "src/app/rahmeneinsaetze/[id]/events/route.test.ts":
          "expectRouteRequiresLogin(route, {});",
        "src/app/view/[token]/feedback/route.ts":
          "export async function POST() {}",
        "src/app/view/[token]/feedback/route.test.ts":
          "expectRouteRequiresToken(route, {});",
      }),
    ).toEqual([
      `src/app/rahmeneinsaetze/[id]/kml/route.ts: its test file src/app/rahmeneinsaetze/[id]/kml/route.test.ts does not call expectUploadRules (${ROUTE_CHECKS})`,
      `src/app/rahmeneinsaetze/[id]/up/route.ts: its test file src/app/rahmeneinsaetze/[id]/up/route.test.ts does not call expectUploadRules (${ROUTE_CHECKS})`,
      `src/app/rahmeneinsaetze/[id]/sync/route.ts: its test file src/app/rahmeneinsaetze/[id]/sync/route.test.ts does not call expectUploadRules (${ROUTE_CHECKS})`,
      `src/app/rahmeneinsaetze/[id]/alias/route.ts: its test file src/app/rahmeneinsaetze/[id]/alias/route.test.ts does not call expectUploadRules (${ROUTE_CHECKS})`,
    ]);
  });
});

describe("checkTestFiles: the public health route", () => {
  it("requires expectPublicRoute for the health route, not the login", () => {
    expect(
      check({
        "src/app/gesund/route.ts": "export async function GET() {}",
        "src/app/gesund/route.test.ts": "expectRouteRequiresLogin(route, {});",
      }),
    ).toEqual([
      `src/app/gesund/route.ts: its test file src/app/gesund/route.test.ts does not call expectPublicRoute (${ROUTE_CHECKS})`,
    ]);
  });

  it("accepts expectPublicRoute for no other route", () => {
    expect(
      check({
        "src/app/x/route.ts": "export async function GET() {}",
        "src/app/x/route.test.ts": "expectPublicRoute(route, {});",
      }),
    ).toEqual([
      `src/app/x/route.ts: its test file src/app/x/route.test.ts does not call expectRouteRequiresLogin (${ROUTE_CHECKS})`,
    ]);
  });
});

describe("checkTestFiles: pages", () => {
  it("requires a test file", () => {
    expect(check({ "src/app/x/page.tsx": "" })).toEqual([
      `src/app/x/page.tsx: no test file - create src/app/x/page.test.tsx calling expectPageRequiresLogin or expectPageForEinsatzleiterMobil or expectPageRequiresLoginChallenge or expectPublicPage (${PAGE_CHECKS})`,
    ]);
  });

  it("accepts a page that requires login or is declared public", () => {
    expect(
      check({
        "src/app/x/page.tsx": "",
        "src/app/x/page.test.ts": "expectPageRequiresLogin(Page, { actAs });",
        "src/app/page.tsx": "",
        "src/app/page.test.ts": "expectPublicPage(Page);",
      }),
    ).toEqual([]);
  });

  it("requires the login check or a public declaration elsewhere", () => {
    expect(
      check({
        "src/app/x/page.tsx": "",
        "src/app/x/page.test.tsx": "it('renders', () => {});",
      }),
    ).toEqual([
      `src/app/x/page.tsx: its test file src/app/x/page.test.tsx does not call expectPageRequiresLogin or expectPageForEinsatzleiterMobil or expectPageRequiresLoginChallenge or expectPublicPage (${PAGE_CHECKS})`,
    ]);
  });

  it("does not count a check that is commented out", () => {
    expect(
      check({
        "src/app/x/page.tsx": "",
        "src/app/x/page.test.tsx":
          "// expectPageRequiresLogin(Page, { actAs });\n/* expectPublicPage(Page); */",
      }),
    ).toEqual([
      `src/app/x/page.tsx: its test file src/app/x/page.test.tsx does not call expectPageRequiresLogin or expectPageForEinsatzleiterMobil or expectPageRequiresLoginChallenge or expectPublicPage (${PAGE_CHECKS})`,
    ]);
  });

  it.each(["describe.skip", "it.only", "it.runIf(false)"])(
    "refuses tests that run selectively (%s), which would skip the checks",
    (call) => {
      expect(
        check({
          "src/app/x/page.tsx": "",
          "src/app/x/page.test.tsx": `expectPageRequiresLogin(Page, { actAs });\n${call}('x', () => {});`,
        }),
      ).toEqual([
        `src/app/x/page.tsx: its test file src/app/x/page.test.tsx skips tests - remove .skip, .skipIf, .runIf, .only and .todo so its checks run (${PAGE_CHECKS})`,
      ]);
    },
  );

  it("requires the token check under view/", () => {
    expect(
      check({
        "src/app/view/[token]/page.tsx": "",
        "src/app/view/[token]/page.test.tsx":
          "expectPageRequiresLogin(Page, { actAs });",
      }),
    ).toEqual([
      `src/app/view/[token]/page.tsx: its test file src/app/view/[token]/page.test.tsx does not call expectPageRequiresToken (${PAGE_CHECKS})`,
    ]);
  });

  it("refuses a public declaration under admin/ and view/", () => {
    expect(
      check({
        "src/app/admin/users/page.tsx": "",
        "src/app/admin/users/page.test.ts":
          "expectPageRequiresAdmin(Page, { actAs });\nexpectPublicPage(Page);",
        "src/app/view/[token]/page.tsx": "",
        "src/app/view/[token]/page.test.tsx":
          "expectPageRequiresToken(Page);\nexpectPublicPage(Page);",
      }),
    ).toEqual([
      `src/app/admin/users/page.tsx: its test file src/app/admin/users/page.test.ts declares the page public with expectPublicPage, but a page under src/app/admin/ cannot be public - remove that call (${PAGE_CHECKS})`,
      `src/app/view/[token]/page.tsx: its test file src/app/view/[token]/page.test.tsx declares the page public with expectPublicPage, but a page under src/app/view/ cannot be public - remove that call (${PAGE_CHECKS})`,
    ]);
  });

  it("requires the Raumgerät checks under raum/ instead of the login", () => {
    expect(
      check({
        "src/app/raum/page.tsx": "",
        "src/app/raum/page.test.tsx":
          "expectPageRequiresLogin(Page, { actAs });",
        "src/app/raum/anmelden/[code]/page.tsx": "",
        "src/app/raum/anmelden/[code]/page.test.tsx":
          "expectPageRequiresRoomDevice(Page, { signOut });",
        "src/app/raum/actions.ts": '"use server";',
        "src/app/raum/actions.test.ts":
          "expectEveryActionRequiresLogin(a, { actAs });\nexpectBadCallsRejected(a);",
        "src/app/raum/events/route.ts": "",
        "src/app/raum/events/route.test.ts":
          "expectRouteRequiresLogin(route, {});",
      }),
    ).toEqual([
      `src/app/raum/page.tsx: its test file src/app/raum/page.test.tsx does not call expectPageRequiresRoomDevice (${PAGE_CHECKS})`,
      `src/app/raum/anmelden/[code]/page.tsx: its test file src/app/raum/anmelden/[code]/page.test.tsx does not call expectPageRequiresRoomCode (${PAGE_CHECKS})`,
      `src/app/raum/actions.ts: its test file src/app/raum/actions.test.ts does not call expectEveryActionRequiresRoomDevice (${ACTION_CHECKS})`,
      `src/app/raum/events/route.ts: its test file src/app/raum/events/route.test.ts does not call expectRouteRequiresRoomDevice (${ROUTE_CHECKS})`,
    ]);
  });

  it("accepts the Raumgerät checks under raum/ and refuses a public page there", () => {
    expect(
      check({
        "src/app/raum/page.tsx": "",
        "src/app/raum/page.test.tsx":
          "expectPageRequiresRoomDevice(Page, { signOut });\nexpectPublicPage(Page);",
        "src/app/raum/actions.ts": '"use server";',
        "src/app/raum/actions.test.ts":
          "expectEveryActionRequiresRoomDevice(a, { signOut });\nexpectBadCallsRejected(a);",
      }),
    ).toEqual([
      `src/app/raum/page.tsx: its test file src/app/raum/page.test.tsx declares the page public with expectPublicPage, but a page under src/app/raum/ cannot be public - remove that call (${PAGE_CHECKS})`,
    ]);
  });

  it("requires the Helfer checks under h/ instead of the login", () => {
    expect(
      check({
        "src/app/h/page.tsx": "",
        "src/app/h/page.test.tsx": "expectPageRequiresLogin(Page, { actAs });",
        "src/app/h/actions.ts": '"use server";',
        "src/app/h/actions.test.ts":
          "expectEveryActionRequiresLogin(a, { actAs });\nexpectBadCallsRejected(a);",
      }),
    ).toEqual([
      `src/app/h/page.tsx: its test file src/app/h/page.test.tsx does not call expectPageForHelfer (${PAGE_CHECKS})`,
      `src/app/h/actions.ts: its test file src/app/h/actions.test.ts does not call expectEveryActionRequiresHelfer (${ACTION_CHECKS})`,
    ]);
  });

  it("requires the Einsatzleiter-mobil checks under m/ instead of the login", () => {
    expect(
      check({
        "src/app/m/page.tsx": "",
        "src/app/m/page.test.ts": "expectPageRequiresLogin(Page, { actAs });",
        "src/app/m/[id]/events/route.ts": "",
        "src/app/m/[id]/events/route.test.ts":
          "expectRouteRequiresLogin(route, {});",
      }),
    ).toEqual([
      `src/app/m/page.tsx: its test file src/app/m/page.test.ts does not call expectPageForEinsatzleiterMobil (${PAGE_CHECKS})`,
      `src/app/m/[id]/events/route.ts: its test file src/app/m/[id]/events/route.test.ts does not call expectRouteRequiresEinsatzleiterMobil (${ROUTE_CHECKS})`,
    ]);
  });

  it("accepts the Einsatzleiter-mobil checks under m/ and refuses a public page there", () => {
    expect(
      check({
        "src/app/m/page.tsx": "",
        "src/app/m/page.test.ts":
          "expectPageForEinsatzleiterMobil(Page, { actAs });\nexpectPublicPage(Page);",
        "src/app/m/[id]/events/route.ts": "",
        "src/app/m/[id]/events/route.test.ts":
          "expectRouteRequiresEinsatzleiterMobil(route, {}, { actAs });",
      }),
    ).toEqual([
      `src/app/m/page.tsx: its test file src/app/m/page.test.ts declares the page public with expectPublicPage, but a page under src/app/m/ cannot be public - remove that call (${PAGE_CHECKS})`,
    ]);
  });

  it("requires the device checks under patienten/ instead of the login", () => {
    expect(
      check({
        "src/app/patienten/page.tsx": "",
        "src/app/patienten/page.test.tsx":
          "expectPageRequiresRoomDevice(Page, { signOut });",
        "src/app/patienten/anmelden/[code]/page.tsx": "",
        "src/app/patienten/anmelden/[code]/page.test.tsx":
          "expectPageRequiresPatientDevice(Page, { signOut });",
        "src/app/patienten/actions.ts": '"use server";',
        "src/app/patienten/actions.test.ts":
          "expectEveryActionRequiresLogin(a, { actAs });\nexpectBadCallsRejected(a);",
        "src/app/patienten/events/route.ts": "",
        "src/app/patienten/events/route.test.ts":
          "expectRouteRequiresRoomDevice(route, {});",
      }),
    ).toEqual([
      `src/app/patienten/page.tsx: its test file src/app/patienten/page.test.tsx does not call expectPageRequiresPatientDevice (${PAGE_CHECKS})`,
      `src/app/patienten/anmelden/[code]/page.tsx: its test file src/app/patienten/anmelden/[code]/page.test.tsx does not call expectPageRequiresPatientCode (${PAGE_CHECKS})`,
      `src/app/patienten/actions.ts: its test file src/app/patienten/actions.test.ts does not call expectEveryActionRequiresPatientDevice (${ACTION_CHECKS})`,
      `src/app/patienten/events/route.ts: its test file src/app/patienten/events/route.test.ts does not call expectRouteRequiresPatientDevice (${ROUTE_CHECKS})`,
    ]);
  });

  it("accepts the device checks under patienten/ and refuses a public page there", () => {
    expect(
      check({
        "src/app/patienten/page.tsx": "",
        "src/app/patienten/page.test.tsx":
          "expectPageRequiresPatientDevice(Page, { signOut });\nexpectPublicPage(Page);",
        "src/app/patienten/actions.ts": '"use server";',
        "src/app/patienten/actions.test.ts":
          "expectEveryActionRequiresPatientDevice(a, { signOut });\nexpectBadCallsRejected(a);",
      }),
    ).toEqual([
      `src/app/patienten/page.tsx: its test file src/app/patienten/page.test.tsx declares the page public with expectPublicPage, but a page under src/app/patienten/ cannot be public - remove that call (${PAGE_CHECKS})`,
    ]);
  });

  it("requires the admin or lead check under admin/", () => {
    expect(
      check({
        "src/app/admin/users/page.tsx": "",
        "src/app/admin/users/page.test.ts": "expectPublicPage(Page);",
      }),
    ).toEqual([
      `src/app/admin/users/page.tsx: its test file src/app/admin/users/page.test.ts does not call expectPageRequiresAdmin or expectPageRequiresLead (${PAGE_CHECKS})`,
      `src/app/admin/users/page.tsx: its test file src/app/admin/users/page.test.ts declares the page public with expectPublicPage, but a page under src/app/admin/ cannot be public - remove that call (${PAGE_CHECKS})`,
    ]);
  });
});
