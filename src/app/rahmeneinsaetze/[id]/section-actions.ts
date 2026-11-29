"use server";

import type { ActionResult } from "@/app/action-result";
import { frameOperationOfSection } from "@/server/frame-operations/frame-operation-of";
import { createSection, renameSection } from "@/server/sections/sections";
import { frameOperationAction } from "./frame-operation-action";

/** Legt einen Abschnitt im Rahmeneinsatz an (auch Mitarbeit). */
export async function createSectionAction(
  frameOperationId: string,
  name: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db, user) => {
      await createSection(db, {
        frameOperationId,
        name,
        actor: user.username,
      });
      return frameOperationId;
    },
  );
}

/** Benennt einen Abschnitt um (auch Mitarbeit). */
export async function renameSectionAction(
  sectionId: string,
  name: string,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfSection(sectionId),
    },
    async (db, user) => {
      const section = await renameSection(db, {
        id: sectionId,
        name,
        actor: user.username,
      });
      return section.frameOperationId;
    },
  );
}
