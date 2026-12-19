import { expect, type Page, test } from "@playwright/test";
import {
  ACCOUNT_NAME,
  assignHelferToLead,
  deploy,
  journal,
  newVehicle,
  openSituation,
  preparedFrameOperation,
  runningFrameOperation,
  signedIn,
  uniqueSuffix,
  writeEntry,
} from "./fixtures";

/** Öffnet das ⋯-Menü eines Rahmeneinsatzes auf /rahmeneinsaetze. */
async function frameOperationMenu(page: Page, name: string): Promise<void> {
  await page.goto("/rahmeneinsaetze");
  await page
    .locator(".mantine-Card-root", { hasText: name })
    .getByRole("button", { name: "Rahmeneinsatz-Aktionen" })
    .click();
}

test("ein Eintrag erscheint beim anderen Platz ohne Neuladen", async ({
  browser,
}) => {
  const id = await runningFrameOperation(`E2E Live ${uniqueSuffix()}`);
  const a = await signedIn(browser, "admin");
  const b = await signedIn(browser, "fuehrung");
  const writer = await openSituation(a, id);
  const reader = await openSituation(b, id);

  const text = `Live-Meldung ${uniqueSuffix()}`;
  await writeEntry(writer, text);
  await expect(journal(reader).getByText(text)).toBeVisible({
    timeout: 10_000,
  });

  await a.close();
  await b.close();
});

test("Übernahme beim Dienst eröffnen: der abgebende Platz sieht sie sofort", async ({
  browser,
}) => {
  const suffix = uniqueSuffix();
  const callSign = `E2E RTW ${suffix}`;
  const fromName = `E2E Abgabe ${suffix}`;
  const toName = `E2E Weinfest ${suffix}`;
  const vehicleId = await newVehicle(callSign);
  const from = await runningFrameOperation(fromName);
  await deploy(from, vehicleId);
  const to = await preparedFrameOperation(toName);
  await deploy(to, vehicleId);

  const watcher = await signedIn(browser, "admin");
  const lead = await signedIn(browser, "fuehrung");
  const situation = await openSituation(watcher, from);
  const page = await lead.newPage();

  await frameOperationMenu(page, toName);
  await page.getByRole("menuitem", { name: "Dienst eröffnen" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(callSign)).toBeVisible();
  await dialog
    .getByRole("radio", { name: `In „${toName}“ übernehmen` })
    .check();
  await dialog.getByRole("button", { name: "Dienst eröffnen" }).click();
  await expect(dialog).toHaveCount(0);

  // Ohne Neuladen: das ETB des abgebenden Rahmeneinsatzes nennt das Ziel.
  await expect(
    journal(situation).getByText(`${callSign} an „${toName}“ übergeben`),
  ).toBeVisible({ timeout: 15_000 });

  await watcher.close();
  await lead.close();
});

test("Abschluss mit wartendem Gerät: Hinweis im Dialog, Eintrag kommt als Nachtrag", async ({
  browser,
}) => {
  const name = `E2E Abschluss ${uniqueSuffix()}`;
  const id = await runningFrameOperation(name);
  const field = await signedIn(browser, "admin");
  const lead = await signedIn(browser, "fuehrung");
  const offline = await openSituation(field, id);

  await field.setOffline(true);
  await expect(
    offline.getByRole("button", { name: /Verbindung getrennt/ }),
  ).toBeVisible();
  const text = `Vor dem Abschluss erfasst ${uniqueSuffix()}`;
  await writeEntry(offline, text);
  // Das Gerät wird ohne Netz zugeklappt (die Offline-Emulation allein
  // trennt die laufende Live-Verbindung nicht). Der Eintrag wartet in
  // seinem Speicher und kommt mit ihm zurück.
  const device = await field.storageState();
  await field.close();

  // Merkt der Server das Ende der Verbindung erst beim nächsten Herzschlag
  // (25 s), nennt der Dialog das Gerät erst danach.
  const page = await lead.newPage();
  const dialog = page.getByRole("dialog");
  await expect(async () => {
    await frameOperationMenu(page, name);
    await page.getByRole("menuitem", { name: "Abschließen" }).click();
    await expect(
      dialog.getByText(/Live-Verbindung in den letzten 30 Minuten verloren/),
    ).toContainText(ACCOUNT_NAME.admin, { timeout: 1_000 });
  }).toPass({ timeout: 60_000, intervals: [2_000] });
  await dialog.getByRole("button", { name: "Abschließen" }).click();
  await expect(dialog).toHaveCount(0);

  // Zurück im Netz: Irgendeine Lageansicht gleicht ab, hier die des
  // inzwischen abgeschlossenen Rahmeneinsatzes.
  const again = await browser.newContext({ storageState: device });
  const back = await again.newPage();
  await back.goto(`/rahmeneinsaetze/${id}`);

  const closed = await lead.newPage();
  await closed.goto(`/rahmeneinsaetze/${id}`);
  await expect(async () => {
    await closed.reload();
    await expect(journal(closed).getByText(text)).toBeVisible({
      timeout: 2_000,
    });
  }).toPass({ timeout: 60_000 });
  await expect(
    journal(closed).getByText(/nach Abschluss nachgetragen/),
  ).toBeVisible();

  await again.close();
  await lead.close();
});

test("Führungsassistenz nach dem Abschluss: ihr Nachtrag geht von „Mein Dienst“ aus nach", async ({
  browser,
}) => {
  const name = `E2E Assistenz ${uniqueSuffix()}`;
  const id = await runningFrameOperation(name);
  await assignHelferToLead(id);
  const field = await signedIn(browser, "helfer");
  const lead = await signedIn(browser, "fuehrung");
  const offline = await openSituation(field, id);

  await field.setOffline(true);
  await expect(
    offline.getByRole("button", { name: /Verbindung getrennt/ }),
  ).toBeVisible();
  const text = `Assistenz vor dem Abschluss ${uniqueSuffix()}`;
  await writeEntry(offline, text);
  const device = await field.storageState();
  await field.close();

  const page = await lead.newPage();
  await frameOperationMenu(page, name);
  await page.getByRole("menuitem", { name: "Abschließen" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Abschließen" }).click();
  await expect(dialog).toHaveCount(0);

  // Mit dem Abschluss endet die Einteilung; die Lageansicht ist zu, „Mein
  // Dienst“ bleibt.
  const again = await browser.newContext({ storageState: device });
  const back = await again.newPage();
  await back.goto("/h");
  await expect(
    back.getByRole("heading", { name: "Mein Dienst" }),
  ).toBeVisible();

  const closed = await lead.newPage();
  await closed.goto(`/rahmeneinsaetze/${id}`);
  await expect(async () => {
    await closed.reload();
    await expect(journal(closed).getByText(text)).toBeVisible({
      timeout: 2_000,
    });
  }).toPass({ timeout: 60_000 });
  await expect(
    journal(closed).getByText(/nach Abschluss nachgetragen/),
  ).toBeVisible();
  await expect(back.getByText(/ETB-Eintrag dieses Geräts/)).toHaveCount(0);

  await again.close();
  await lead.close();
});
