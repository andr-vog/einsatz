"use server";

import type { ActionResult } from "@/app/action-result";
import { requireRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";
import {
  isSystemLogCategory,
  listSystemLogPage,
  type SystemLogCategory,
} from "@/server/systemlog/system-log";
import type { SystemLogItem } from "./SystemLogPanel";

export interface SystemLogPage {
  entries: SystemLogItem[];
  hasMore: boolean;
}

/**
 * Lädt eine Seite des Systemprotokolls: die Einträge der Art `category`,
 * älter als `beforeId`, oder ohne `beforeId` ab dem jüngsten.
 */
export async function loadSystemLogAction(
  category: SystemLogCategory,
  beforeId: string | null,
): Promise<ActionResult & { page?: SystemLogPage }> {
  await requireRight("systemprotokoll-lesen");
  if (!isSystemLogCategory(category)) return { error: "Unbekannte Art." };
  if (
    beforeId !== null &&
    (typeof beforeId !== "string" || !isUuid(beforeId))
  ) {
    return { error: "Ungültige ID." };
  }
  const { entries, hasMore } = await listSystemLogPage(getDb(), {
    category,
    beforeId,
  });
  return { page: { entries: entries.map(toItem), hasMore } };
}

const toItem = (e: {
  id: string;
  occurredAt: Date;
  actor: string | null;
  text: string;
  ip: string | null;
}): SystemLogItem => ({
  id: e.id,
  occurredAt: e.occurredAt.toISOString(),
  actor: e.actor,
  text: e.text,
  ip: e.ip,
});
