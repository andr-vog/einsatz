import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { expect, test as setup } from "@playwright/test";
import {
  DEV_ACCOUNTS,
  devSeedConfig,
  devTotpCode,
} from "../scripts/dev/dev-seed";
import { type Account, e2eDb, SIGNED_IN } from "./fixtures";

/**
 * Meldet die Testkonten einmal über die Login-Seite an und merkt sich die
 * Sitzung. Jede Anmeldung verbraucht einen TOTP-Zeitschritt; die Tests
 * melden sich deshalb nicht selbst an.
 */
for (const account of Object.keys(SIGNED_IN) as Account[]) {
  setup(`${account} anmelden`, async ({ page }) => {
    const spec = DEV_ACCOUNTS.find((a) => a.key === account);
    if (!spec) throw new Error(`Kein Testkonto ${account}`);
    const { password, totpSecret } = devSeedConfig(process.env);
    await page.goto("/login");
    await page.locator("input[name=username]").fill(spec.username);
    await page.locator("input[name=password]").fill(password);
    await page.getByRole("button", { name: "Anmelden", exact: true }).click();
    await page.waitForURL("**/login/zweiter-faktor");
    const code = await devTotpCode(e2eDb(), account, totpSecret);
    await page.locator("input[name=code]").fill(code);
    await page.getByRole("button", { name: "Bestätigen" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"));
    await expect(page).not.toHaveURL(/\/login/);
    mkdirSync(dirname(SIGNED_IN[account]), { recursive: true });
    await page.context().storageState({ path: SIGNED_IN[account] });
  });
}
