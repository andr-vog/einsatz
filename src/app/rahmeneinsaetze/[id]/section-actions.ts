"use server";

import type { ActionResult } from "@/app/action-result";
import { actorName } from "@/server/auth/users";
import { frameOperationOfSection } from "@/server/frame-operations/frame-operation-of";
import { createSection, renameSection } from "@/server/sections/sections";
import { frameOperationAction } from "./frame-operation-action";

/** Legt einen Abschnitt im Rahmeneinsatz an (auch Führungsassistenz). */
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
        actor: actorName(user),
      });
      return frameOperationId;
    },
  );
}

/** Benennt einen Abschnitt um (auch Führungsassistenz). */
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
        actor: actorName(user),
      });
      return section.frameOperationId;
    },
  );
}
