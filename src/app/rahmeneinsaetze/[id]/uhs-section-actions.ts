"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { actorName } from "@/server/auth/users";
import { getDb } from "@/server/db/pg";
import {
  frameOperationOfStation,
  frameOperationOfUhsSection,
} from "@/server/frame-operations/frame-operation-of";
import { getPatientDb } from "@/server/patient-records/patient-db";
import { sectionOccupied } from "@/server/patient-records/placements";
import {
  createUhsSection,
  moveUhsSection,
  retireUhsSection,
  updateUhsSection,
} from "@/server/uhs/uhs-sections";
import {
  frameOperationAction,
  revalidateFrameOperation,
} from "./frame-operation-action";

/**
 * Die Bereiche einer UHS aus Sicht der Führung (Spezifikation 22,
 * Entscheidung 3): Admin und Führung pflegen sie wie das UHS-Gerät vor Ort.
 * Die Belegung selbst ändert nur das UHS-Gerät.
 */

function done(frameOperationId: string): string {
  revalidatePath(`/rahmeneinsaetze/${frameOperationId}/patienten`);
  revalidateFrameOperation(frameOperationId);
  return frameOperationId;
}

/** Legt einen Bereich der UHS an. */
export async function createUhsSectionAsLeadAction(
  stationId: string,
  section: unknown,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-führen",
      frameOperation: frameOperationOfStation(stationId),
    },
    async (db, user) =>
      done(
        (
          await createUhsSection(db, {
            stationId,
            section,
            actor: actorName(user),
          })
        ).frameOperationId,
      ),
  );
}

/** Ändert Name, Plätze oder Farbe eines Bereichs. */
export async function updateUhsSectionAsLeadAction(
  sectionId: string,
  section: unknown,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-führen",
      frameOperation: frameOperationOfUhsSection(sectionId),
    },
    async (db, user) =>
      done(
        await updateUhsSection(db, {
          sectionId,
          section,
          actor: actorName(user),
        }),
      ),
  );
}

/** Schiebt einen Bereich nach oben oder unten. */
export async function moveUhsSectionAsLeadAction(
  sectionId: string,
  direction: string,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-führen",
      frameOperation: frameOperationOfUhsSection(sectionId),
    },
    async (db) => done(await moveUhsSection(db, { sectionId, direction })),
  );
}

/** Legt einen leeren Bereich still. */
export async function retireUhsSectionAsLeadAction(
  sectionId: string,
): Promise<ActionResult> {
  const frameOperationOf = frameOperationOfUhsSection(sectionId);
  return frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationOf },
    async (db, user) => {
      const frameOperationId = (await frameOperationOf(getDb())) ?? "";
      return done(
        await retireUhsSection(db, {
          sectionId,
          actor: actorName(user),
          occupied: (id) =>
            sectionOccupied(getPatientDb(), frameOperationId, id),
        }),
      );
    },
  );
}
