"use server";

import type {
  NearestAddressResult,
  What3WordsResult,
} from "@/map/location-services";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import {
  FRAME_OPERATION_CLOSED,
  frameOperationIsClosed,
} from "@/server/frame-operations/frame-operations";
import { nearestAddress } from "@/server/geocoder/geocode-service";
import {
  positionOf,
  type What3WordsAnswer,
  wordsAt,
} from "@/server/what3words/what3words-service";

// Was die Standortanzeige und die Kartensuche bei externen Diensten über
// einen Punkt erfragen, jeweils auf Knopfdruck. Nur für Angemeldete mit
// Zugang zum Rahmeneinsatz; Ansichtslinks haben keinen Weg hierher. Ein
// abgeschlossener Rahmeneinsatz verbraucht kein Kontingent mehr.

/** Die drei Wörter eines Punkts. */
export async function what3wordsAtAction(
  frameOperationId: string,
  position: { lat: number; lng: number },
): Promise<What3WordsResult> {
  if (await refused(frameOperationId)) return { error: FRAME_OPERATION_CLOSED };
  return forBrowser(await wordsAt(position));
}

/** Der Punkt zu drei Wörtern. */
export async function what3wordsPositionAction(
  frameOperationId: string,
  words: string,
): Promise<What3WordsResult> {
  if (await refused(frameOperationId)) return { error: FRAME_OPERATION_CLOSED };
  return forBrowser(await positionOf(words));
}

/** Die nächste Adresse eines Punkts (Rückwärtssuche). */
export async function nearestAddressAction(
  frameOperationId: string,
  position: { lat: number; lng: number },
): Promise<NearestAddressResult> {
  if (await refused(frameOperationId)) return { error: FRAME_OPERATION_CLOSED };
  const answer = await nearestAddress(position);
  return "address" in answer ? answer.address : answer;
}

/** Prüft Anmeldung und Recht; `true`, wenn der Rahmeneinsatz abgeschlossen ist. */
async function refused(frameOperationId: string): Promise<boolean> {
  await requireFrameOperationRight("einsätze-mitarbeiten", frameOperationId);
  return frameOperationIsClosed(getDb(), frameOperationId);
}

function forBrowser(answer: What3WordsAnswer): What3WordsResult {
  if ("error" in answer) return answer;
  const { words, nearestPlace, lat, lng } = answer.square;
  return { words, nearestPlace, lat, lng };
}
