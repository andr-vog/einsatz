import { writeFileSync } from "node:fs";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Page,
} from "@playwright/test";
import { generateSync } from "otplib";
import {
  countDuplicates,
  ENTRY_MARK,
  entryMark,
  entryText,
  type Measurements,
  type Options,
  osmandUrl,
  readOptions,
  report,
  runId,
  userOfViewer,
} from "./lasttest-stats";

/**
 * `npm run lasttest`: Lasttest gegen eine kurzlebige Kopie des Servers
 * (Spezifikation 27, PR 7). Öffnet echte Lageansichten in Chromium, legt
 * Einsätze an, schreibt ETB-Einträge (auf Wunsch von mehreren Arbeitsplätzen
 * gleichzeitig, `LT_WRITERS`), schickt auf Wunsch Ortungen an Traccar
 * und misst, wie lange Server-Actions, die Live-Anzeige und das Neuladen der
 * Lageansichten dauern. Anleitung: docs/lasttest.md. Nie gegen den
 * Produktivserver: Alles landet in einer Übung „Lasttest …“.
 */

const VIEWPORT = { width: 1280, height: 800 };

/** Merkt sich je Eintragsmarke, wann sie zum ersten Mal auf der Seite stand. */
const SEEN_SCRIPT = `
  window.__lasttest = {};
  const scan = (node) => {
    for (const match of (node.textContent || "").matchAll(/${ENTRY_MARK.source}/g)) {
      if (!(match[1] in window.__lasttest)) window.__lasttest[match[1]] = Date.now();
    }
  };
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) scan(node);
      if (record.type === "characterData") scan(record.target);
    }
  }).observe(document, { childList: true, subtree: true, characterData: true });
`;

async function ask(question: string, hidden = false): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout, terminal: true });
  if (hidden) {
    // Die Eingabe nicht mitschreiben (Passwort).
    const write = (rl as unknown as { _writeToOutput: (s: string) => void })
      ._writeToOutput;
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput =
      (s: string) => {
        if (s.startsWith(question)) write.call(rl, s);
      };
  }
  const answer = await rl.question(question);
  rl.close();
  if (hidden) stdout.write("\n");
  return answer.trim();
}

/** Meldet ein Konto an wie die Login-Seite; den zweiten Faktor fragt sie ab. */
async function signIn(
  browser: Browser,
  options: Options,
  username: string,
  password: string,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    baseURL: options.baseUrl,
    viewport: VIEWPORT,
  });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator("input[name=username]").fill(username);
  await page.locator("input[name=password]").fill(password);
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.waitForURL((url) => url.pathname !== "/login", {
    timeout: 30_000,
  });
  if (new URL(page.url()).pathname === "/login/zweiter-faktor") {
    const secret = process.env.LT_TOTP_SECRET;
    const code = secret
      ? generateSync({ secret })
      : await ask(`Code des zweiten Faktors für ${username}: `);
    await page.locator("input[name=code]").fill(code);
    await page.getByRole("button", { name: "Bestätigen" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
      timeout: 30_000,
    });
  }
  await page.close();
  return context;
}

/** Legt die Übung „Lasttest …“ an und liefert ihre ID. */
async function createExercise(page: Page): Promise<string> {
  const name = `Lasttest ${new Date().toISOString().slice(0, 16).replace("T", " ")}`;
  await page.goto("/rahmeneinsaetze");
  await page.getByRole("button", { name: "Neuer Rahmeneinsatz" }).click();
  await page.getByLabel("Bezeichnung").fill(name);
  await page.getByRole("checkbox", { name: /Übung\/Test/ }).check();
  await page.getByRole("button", { name: "Rahmeneinsatz eröffnen" }).click();
  await page.waitForURL(/\/rahmeneinsaetze\/[0-9a-f-]{36}$/, {
    timeout: 60_000,
  });
  console.log(`Übung „${name}“ angelegt: ${page.url()}`);
  return new URL(page.url()).pathname.split("/").at(-1) as string;
}

/**
 * Öffnet eine Lageansicht und zeichnet auf, wann welcher Eintrag zum ersten
 * Mal erscheint und wie lange jedes Neuladen dauert.
 */
async function openViewer(
  context: BrowserContext,
  frameOperationId: string,
  refreshes: number[],
): Promise<Page> {
  const page = await context.newPage();
  // Als Text, nicht als Funktion: tsx fügte sonst Hilfsaufrufe (`__name`)
  // ein, die es im Browser nicht gibt.
  await page.addInitScript(SEEN_SCRIPT);
  page.on("requestfinished", (request) => {
    if (request.headers().rsc !== "1") return;
    const timing = request.timing();
    if (timing.responseEnd > 0) refreshes.push(timing.responseEnd);
  });
  await page.goto(`/rahmeneinsaetze/${frameOperationId}`);
  await page.getByLabel("Neuer Eintrag").waitFor({ timeout: 60_000 });
  return page;
}

async function createIncidents(
  page: Page,
  options: Options,
  times: number[],
): Promise<void> {
  await page.getByRole("button", { name: "Einsätze" }).first().click();
  for (let i = 1; i <= options.incidents; i++) {
    await page.getByRole("button", { name: "Neuer Einsatz" }).first().click();
    await page.getByLabel("Bezeichnung").fill(`Lasttest-Einsatz ${i}`);
    const start = Date.now();
    await page.getByRole("button", { name: "Einsatz eröffnen" }).click();
    await page
      .getByRole("button", { name: "Neuer Einsatz" })
      .first()
      .waitFor({ timeout: 60_000 });
    times.push(Date.now() - start);
    if (i % 10 === 0) console.log(`${i} Einsätze angelegt`);
  }
  await page.getByRole("button", { name: "ETB" }).first().click();
}

async function writeEntries(
  page: Page,
  options: Options,
  times: number[],
  sentAt: Map<string, number>,
  writer: number,
): Promise<void> {
  // Je Arbeitsplatz eine eigene Kennung: Die Marken bleiben eindeutig.
  const run = runId();
  const field = page.getByLabel("Neuer Eintrag");
  for (let i = 1; i <= options.entries; i++) {
    const started = Date.now();
    await field.fill(entryText(run, i));
    sentAt.set(entryMark(run, i), Date.now());
    await field.press("Control+Enter");
    await page.waitForFunction(
      () =>
        (
          document.querySelector(
            'textarea[aria-label="Neuer Eintrag"]',
          ) as HTMLTextAreaElement | null
        )?.value === "",
      undefined,
      { timeout: 60_000 },
    );
    times.push(Date.now() - started);
    if (i % 100 === 0)
      console.log(`Arbeitsplatz ${writer + 1}: ${i} ETB-Einträge geschrieben`);
    const rest = options.entryIntervalMs - (Date.now() - started);
    if (rest > 0) await page.waitForTimeout(rest);
  }
}

/** Schickt alle `positionIntervalMs` je Gerät eine Ortung, bis `stop()`. */
function sendPositions(options: Options, m: Measurements): () => void {
  if (!options.osmandUrl) return () => {};
  const base = options.osmandUrl;
  let round = 0;
  const tick = () => {
    const now = new Date();
    options.deviceIds.forEach((id, index) => {
      m.positionsSent++;
      fetch(osmandUrl(base, id, round, index, now), {
        signal: AbortSignal.timeout(5_000),
      })
        .then((response) => {
          if (!response.ok) m.positionsFailed++;
        })
        .catch(() => {
          m.positionsFailed++;
        });
    });
    round++;
  };
  tick();
  const timer = setInterval(tick, options.positionIntervalMs);
  return () => clearInterval(timer);
}

async function main() {
  const options = readOptions(process.env);
  const password =
    process.env.LT_PASSWORD ?? (await ask("Passwort der Konten: ", true));
  const m: Measurements = {
    incidentActions: [],
    entryActions: [],
    liveLatencies: [],
    refreshes: [],
    missing: 0,
    positionsSent: 0,
    positionsFailed: 0,
    durationMs: 0,
    viewers: options.viewers,
    writers: options.writers,
    duplicates: 0,
  };
  const browser = await chromium.launch();
  try {
    const contexts: BrowserContext[] = [];
    for (const user of options.users) {
      contexts.push(await signIn(browser, options, user, password));
      console.log(`${user} angemeldet`);
    }
    const writer = await contexts[0].newPage();
    const frameOperationId =
      options.frameOperationId ?? (await createExercise(writer));
    await writer.goto(`/rahmeneinsaetze/${frameOperationId}`);
    // Weitere schreibende Arbeitsplätze, je mit eigenem Konto.
    const writers = [writer];
    for (let w = 1; w < options.writers; w++) {
      const page = await contexts[w].newPage();
      await page.goto(`/rahmeneinsaetze/${frameOperationId}`);
      await page.getByLabel("Neuer Eintrag").waitFor({ timeout: 60_000 });
      writers.push(page);
    }

    const viewers: Page[] = [];
    for (let i = 0; i < options.viewers; i++) {
      const context = contexts[userOfViewer(i, options.users)];
      viewers.push(await openViewer(context, frameOperationId, m.refreshes));
    }
    console.log(`${viewers.length} Lageansichten offen`);

    const started = Date.now();
    const stopPositions = sendPositions(options, m);
    const sentAt = new Map<string, number>();
    try {
      await createIncidents(writer, options, m.incidentActions);
      await Promise.all(
        writers.map((page, w) =>
          writeEntries(page, options, m.entryActions, sentAt, w),
        ),
      );
      // Den letzten Einträgen Zeit geben, überall anzukommen.
      await writer.waitForTimeout(10_000);
    } finally {
      stopPositions();
    }
    m.durationMs = Date.now() - started;

    for (const viewer of viewers) {
      const seen = await viewer.evaluate(
        () =>
          (window as unknown as { __lasttest: Record<string, number> })
            .__lasttest,
      );
      for (const [mark, sent] of sentAt) {
        const at = seen[mark];
        if (at === undefined) m.missing++;
        else m.liveLatencies.push(at - sent);
      }
    }

    m.duplicates = countDuplicates(
      (await viewers[0]?.evaluate(() => document.body.innerText)) ?? "",
    );

    const text = report(m);
    console.log(`\n${text}`);
    const file = `lasttest-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    writeFileSync(file, JSON.stringify({ options, measurements: m }, null, 2));
    console.log(`Einzelwerte: ${file}`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
