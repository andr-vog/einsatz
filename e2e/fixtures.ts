import { randomBytes } from "node:crypto";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { findUserByUsername } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { openDb } from "@/server/db/pg";
import {
  createFrameOperation,
  prepareFrameOperation,
} from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { listFrameOperations } from "@/server/frame-operations/frame-operations";
import { assign } from "@/server/helfer/assignments";
import { createVehicle } from "@/server/masterdata/vehicles";
import { deployVehicle } from "@/server/vehicles/frame-operation-vehicles";
import { DEV_FRAME_OPERATION_NAME, DEV_HELFER } from "../scripts/dev/dev-seed";
import { e2eDatabaseUrl } from "./database";

/** Die gespeicherten Anmeldungen aus `anmelden.setup.ts`. */
export const SIGNED_IN = {
  admin: "e2e/.auth/admin.json",
  fuehrung: "e2e/.auth/fuehrung.json",
  helfer: "e2e/.auth/helfer.json",
} as const;

export type Account = keyof typeof SIGNED_IN;

/** Die Anzeigenamen, unter denen die Testkonten im Abschlussdialog stehen. */
export const ACCOUNT_NAME: Record<Account, string> = {
  admin: "admin@dev.local",
  fuehrung: "fuehrung@dev.local",
  helfer: "Mia Mitarbeit (DEV)",
};

let db: Db | null = null;

/** Die Datenbank des laufenden Servers, für Testdaten ohne Klickstrecke. */
export function e2eDb(): Db {
  db ??= openDb(e2eDatabaseUrl());
  return db;
}

/** Eine kurze Kennung, damit Namen und Funkrufnamen je Test eindeutig sind. */
export function uniqueSuffix(): string {
  return randomBytes(3).toString("hex");
}

export async function signedIn(
  browser: Browser,
  account: Account,
): Promise<BrowserContext> {
  return browser.newContext({ storageState: SIGNED_IN[account] });
}

/** Ein laufender Rahmeneinsatz, angelegt wie über „Neuer Rahmeneinsatz“. */
export async function runningFrameOperation(name: string): Promise<string> {
  return (await createFrameOperation(e2eDb(), { name })).id;
}

/** Ein Rahmeneinsatz in Vorbereitung („Dienst vorbereiten“). */
export async function preparedFrameOperation(name: string): Promise<string> {
  return (
    await prepareFrameOperation(e2eDb(), { name, actor: "fuehrung@dev.local" })
  ).id;
}

/** Legt ein Fahrzeug in den Stammdaten an und liefert seine ID. */
export async function newVehicle(callSign: string): Promise<string> {
  const vehicle = await createVehicle(
    e2eDb(),
    {
      callSign,
      vehicleType: "RTW",
      organizationalUnitId: null,
      defaultCrew: { leaders: 0, subLeaders: 1, crew: 1 },
      composition: null,
      traccarDevice: null,
    },
    "admin@dev.local",
  );
  return vehicle.id;
}

export async function deploy(
  frameOperationId: string,
  vehicleId: string,
): Promise<void> {
  await deployVehicle(e2eDb(), {
    frameOperationId,
    vehicleId,
    actor: "fuehrung@dev.local",
  });
}

/** Öffnet die Lageansicht und wartet, bis das ETB schreibbar und live ist. */
export async function openSituation(
  context: BrowserContext,
  frameOperationId: string,
): Promise<Page> {
  const page = await context.newPage();
  // „Live“ steht schon da, bevor der Live-Strom offen ist; erst seine
  // Antwort sagt, dass der Server die Lageansicht kennt.
  const stream = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/rahmeneinsaetze/${frameOperationId}/events`) &&
      response.status() === 200,
  );
  await page.goto(`/rahmeneinsaetze/${frameOperationId}`);
  await stream;
  await expect(page.getByLabel("Neuer Eintrag")).toBeVisible();
  await expect(liveBadge(page)).toBeVisible();
  return page;
}

/** Das grüne „Live“ der Lageansicht. */
export function liveBadge(page: Page) {
  return page.getByLabel(/^Live verbunden/).first();
}

/** Schreibt einen ETB-Eintrag wie mit Strg+Enter. */
export async function writeEntry(page: Page, text: string): Promise<void> {
  const field = page.getByLabel("Neuer Eintrag");
  await field.fill(text);
  await field.press("Control+Enter");
  await expect(field).toHaveValue("");
}

/** Der Teil der Seite, in dem das ETB seine Einträge zeigt. */
export function journal(page: Page) {
  return page.locator("main");
}

/**
 * Teilt den Testhelfer als Führungsassistenz im Rahmeneinsatz ein. Er darf
 * nur in einem laufenden eingeteilt sein; „Übung Dev“ aus dem Seed wird
 * dafür abgeschlossen.
 */
export async function assignHelferToLead(
  frameOperationId: string,
): Promise<void> {
  const db = e2eDb();
  for (const o of await listFrameOperations(db)) {
    if (o.name === DEV_FRAME_OPERATION_NAME && o.status === "active") {
      await closeFrameOperation(db, o.id, "fuehrung@dev.local");
    }
  }
  const helfer = await findUserByUsername(db, DEV_HELFER.username);
  if (!helfer) throw new Error("Testhelfer fehlt");
  await assign(
    db,
    frameOperationId,
    {
      userId: helfer.id,
      target: { place: "fuehrung" },
      function: "fuehrungsassistenz",
    },
    "fuehrung@dev.local",
  );
}
