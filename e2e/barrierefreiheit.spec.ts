import AxeBuilder from "@axe-core/playwright";
import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import {
  type Account,
  openSituation,
  runningFrameOperation,
  SIGNED_IN,
  uniqueSuffix,
  writeEntry,
} from "./fixtures";

/**
 * Barrierefreiheit der Hauptseiten mit axe-core, in hellem und dunklem
 * Design. Geprüft werden die Regeln für WCAG 2.1 A und AA: Beschriftungen,
 * Kontrast, Rollen, Namen von Knöpfen und Links.
 */
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

type Scheme = "light" | "dark";

async function check(page: Page): Promise<void> {
  // Mantine blendet manches weich ein; erst danach stimmen die Farben.
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  const result = await new AxeBuilder({ page })
    .withTags(WCAG)
    // Die Kartenkacheln sind Bilder des Kartendienstes; ihre Beschriftung
    // liegt nicht bei uns.
    .exclude(".leaflet-tile-pane")
    .analyze();
  const report = result.violations.map((v) => ({
    regel: v.id,
    schwere: v.impact,
    hilfe: v.help,
    stellen: v.nodes.map((n) => ({
      ziel: n.target.join(" "),
      html: n.html.slice(0, 160),
      befund: n.failureSummary?.split("\n").slice(1).join(" ").trim(),
    })),
  }));
  expect(report, JSON.stringify(report, null, 2)).toEqual([]);
}

async function context(
  browser: Browser,
  scheme: Scheme,
  account?: Account,
): Promise<BrowserContext> {
  return browser.newContext({
    colorScheme: scheme,
    storageState: account ? SIGNED_IN[account] : undefined,
  });
}

for (const scheme of ["light", "dark"] as const) {
  const design = scheme === "light" ? "hell" : "dunkel";

  test.describe(`Barrierefreiheit (${design})`, () => {
    const pages: { name: string; path: string; account?: Account }[] = [
      { name: "Anmeldung", path: "/login" },
      { name: "Übersicht", path: "/uebersicht", account: "fuehrung" },
      { name: "Rahmeneinsätze", path: "/rahmeneinsaetze", account: "fuehrung" },
      { name: "Mein Dienst", path: "/h", account: "helfer" },
      { name: "Mobilansicht", path: "/m", account: "fuehrung" },
      { name: "Patienten", path: "/patienten", account: "fuehrung" },
    ];

    for (const { name, path, account } of pages) {
      test(name, async ({ browser }) => {
        const ctx = await context(browser, scheme, account);
        const page = await ctx.newPage();
        await page.goto(path);
        await expect(page).toHaveURL(new RegExp(`${path}$`));
        await check(page);
        await ctx.close();
      });
    }

    test("Lageansicht mit ETB", async ({ browser }) => {
      const id = await runningFrameOperation(`E2E axe ${uniqueSuffix()}`);
      const ctx = await context(browser, scheme, "fuehrung");
      const page = await openSituation(ctx, id);
      // Mit einem Eintrag, damit auch die ETB-Liste geprüft wird.
      await writeEntry(page, "Lagemeldung für die Prüfung");
      await expect(page.getByText("Lagemeldung für die Prüfung")).toBeVisible();
      await check(page);
      await ctx.close();
    });
  });
}
