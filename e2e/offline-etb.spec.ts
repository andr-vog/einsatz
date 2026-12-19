import { expect, test } from "@playwright/test";
import {
  journal,
  liveBadge,
  openSituation,
  runningFrameOperation,
  signedIn,
  uniqueSuffix,
  writeEntry,
} from "./fixtures";

const QUEUE_KEY = "einsatz:etb-warteschlange";

test("offline geschrieben, nach der Rückkehr bei allen angekommen", async ({
  browser,
}) => {
  const id = await runningFrameOperation(`E2E Offline ${uniqueSuffix()}`);
  const writer = await signedIn(browser, "admin");
  const reader = await signedIn(browser, "fuehrung");
  const page = await openSituation(writer, id);
  const other = await openSituation(reader, id);

  await writer.setOffline(true);
  await expect(
    page.getByRole("button", { name: /Verbindung getrennt/ }),
  ).toBeVisible();
  const text = `Offline-Meldung ${uniqueSuffix()}`;
  await writeEntry(page, text);
  await expect(
    page.getByRole("button", { name: /Verbindung getrennt/ }),
  ).toContainText("1 warten");
  expect(
    await page.evaluate((key) => localStorage.getItem(key), QUEUE_KEY),
  ).toContain(text);
  await expect(journal(other).getByText(text)).toHaveCount(0);

  await writer.setOffline(false);
  await expect(journal(other).getByText(text)).toBeVisible({ timeout: 45_000 });
  await expect(liveBadge(page)).toBeVisible({ timeout: 45_000 });
  expect(
    await page.evaluate((key) => localStorage.getItem(key), QUEUE_KEY),
  ).toBeNull();
  // Genau einmal angekommen, auch wenn der Abgleich mehrfach lief.
  await page.reload();
  await expect(journal(page).getByText(text)).toHaveCount(1);

  await writer.close();
  await reader.close();
});

test("Speicher voll: der Eintrag bleibt im Feld, mit klarer Meldung", async ({
  browser,
}) => {
  const id = await runningFrameOperation(`E2E Speicher ${uniqueSuffix()}`);
  const writer = await signedIn(browser, "admin");
  // Als Text, nicht als Funktion: so landet kein Hilfscode des Transpilers
  // im Browser.
  await writer.addInitScript(`
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (window.__speicherVoll && key === ${JSON.stringify(QUEUE_KEY)}) {
        throw new DOMException("voll", "QuotaExceededError");
      }
      return setItem.call(this, key, value);
    };
  `);
  const page = await openSituation(writer, id);
  await page.evaluate(() => {
    (window as unknown as { __speicherVoll: boolean }).__speicherVoll = true;
  });

  await writer.setOffline(true);
  await expect(
    page.getByRole("button", { name: /Verbindung getrennt/ }),
  ).toBeVisible();
  const text = `Nicht speicherbar ${uniqueSuffix()}`;
  const field = page.getByLabel("Neuer Eintrag");
  await field.fill(text);
  await field.press("Control+Enter");
  await expect(
    page.getByText(/ließ sich weder senden noch auf diesem Gerät speichern/),
  ).toBeVisible();
  await expect(field).toHaveValue(text);

  await writer.close();
});
