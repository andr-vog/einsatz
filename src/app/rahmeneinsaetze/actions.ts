"use server";

import { redirect } from "next/navigation";
import { plannedStartFromInput } from "@/frame-operations/planned-start";
import type { LocateResult } from "@/incidents/IncidentForm";
import { siteHitNear } from "@/incidents/incident";
import { locateSite } from "@/incidents/locate-site";
import { FALLBACK_VIEW } from "@/map/view";
import { requireRight } from "@/server/auth/current-user";
import { actorName } from "@/server/auth/users";
import { getDb } from "@/server/db/pg";
import {
  createFrameOperation,
  prepareFrameOperation,
} from "@/server/frame-operations/create-frame-operation";
import {
  geocodeQuery,
  nearestAddress,
} from "@/server/geocoder/geocode-service";
import { createSingleIncident } from "@/server/incidents/single-incident";
import { readOrganizationDefaultView } from "@/server/settings/app-settings";
import {
  assertObject,
  formText,
  INVALID_FORM_DATA,
  ValidationError,
} from "@/server/validation";
import {
  positionOf,
  what3wordsClient,
} from "@/server/what3words/what3words-service";
import type { IncidentInput } from "./[id]/incident-actions";
import type { FrameOperationFormState } from "./NewFrameOperationForm";

/** Das Häkchen „Übung/Test“ des Formulars. */
const exerciseFrom = (formData: FormData): boolean =>
  formData.get("exercise") === "on";

/** „Dienst vorbereiten“: ein Rahmeneinsatz in Vorbereitung, ohne ETB. */
export async function prepareFrameOperationAction(
  _prev: FrameOperationFormState,
  formData: FormData,
): Promise<FrameOperationFormState> {
  const user = await requireRight("einsätze-führen");
  if (!(formData instanceof FormData)) return { error: INVALID_FORM_DATA };
  let frameOperationId: string;
  try {
    const name = formText(formData, "name", "Die Bezeichnung");
    const description = formText(formData, "description", "Die Beschreibung");
    const plannedStart = plannedStartFromInput(
      formText(formData, "plannedStart", "Der geplante Beginn"),
    );
    if (plannedStart === undefined) {
      throw new ValidationError("Der geplante Beginn ist ungültig.");
    }
    const frameOperation = await prepareFrameOperation(getDb(), {
      name,
      description,
      plannedStart,
      actor: actorName(user),
      exercise: exerciseFrom(formData),
    });
    frameOperationId = frameOperation.id;
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }

  redirect(`/rahmeneinsaetze/${frameOperationId}`);
}

export async function createFrameOperationAction(
  _prev: FrameOperationFormState,
  formData: FormData,
): Promise<FrameOperationFormState> {
  await requireRight("einsätze-führen");
  if (!(formData instanceof FormData)) return { error: INVALID_FORM_DATA };
  let frameOperationId: string;
  try {
    const name = formText(formData, "name", "Die Bezeichnung");
    const description = formText(formData, "description", "Die Beschreibung");
    const frameOperation = await createFrameOperation(getDb(), {
      name,
      description,
      exercise: exerciseFrom(formData),
    });
    frameOperationId = frameOperation.id;
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }

  redirect(`/rahmeneinsaetze/${frameOperationId}`);
}

/**
 * „Einsatz anlegen“: ein Einzeleinsatz mit E 1, aus dem Formular eines
 * Einsatzes. Eine neue Einsatzstelle „in der Kartenmitte“ (`"new"`) kommt in
 * die Mitte des Standardausschnitts der Organisation.
 */
export async function createSingleIncidentAction(
  input: IncidentInput & {
    site: { lat: number; lng: number } | "new" | null;
    freeText: string | null;
    exercise?: boolean;
  },
): Promise<{ error?: string }> {
  const user = await requireRight("einsätze-führen");
  let frameOperationId: string;
  try {
    assertObject(input, "Ungültige Angaben zum Einsatz.");
    const site = input.site === "new" ? await organizationCentre() : input.site;
    const created = await createSingleIncident(getDb(), {
      title: input.title,
      keyword: input.keyword,
      address: input.address,
      reporter: input.reporter,
      reportedAt:
        input.reportedAt === null || input.reportedAt === undefined
          ? null
          : new Date(input.reportedAt),
      // Ein vorhandenes Kartenzeichen weist createSingleIncident ab.
      site,
      freeText: input.freeText,
      actor: actorName(user),
      exercise: input.exercise === true,
    });
    frameOperationId = created.frameOperationId;
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  redirect(`/rahmeneinsaetze/${frameOperationId}`);
}

/**
 * „Auf Karte suchen“ beim Anlegen eines Einzeleinsatzes: der erste Treffer
 * höchstens 25 km von der Mitte des Standardausschnitts der Organisation;
 * eine What3Words-Adresse genau, mit Straße aus der Rückwärtssuche.
 */
export async function locateSiteAction(address: string): Promise<LocateResult> {
  await requireRight("einsätze-führen");
  if (typeof address !== "string") return { error: "Ungültige Adresse." };
  const centre = await organizationCentre();
  return locateSite(address, {
    searchAddress: async (text) => {
      let hits: { label: string; lat: number; lng: number }[] = [];
      try {
        hits = await geocodeQuery(text, undefined, centre);
      } catch {
        hits = [];
      }
      const hit = siteHitNear(hits, centre);
      return hit
        ? { hit: { label: hit.label, lat: hit.lat, lng: hit.lng } }
        : {
            error: `„${text}“ nicht im Umkreis von 25 km um die Kartenmitte gefunden.`,
          };
    },
    what3words: what3wordsClient()
      ? {
          positionOf: async (words) => {
            const answer = await positionOf(words);
            return "square" in answer ? answer.square : answer;
          },
          nearestAddress: async (position) => {
            const answer = await nearestAddress(position);
            return "address" in answer ? answer.address : answer;
          },
        }
      : null,
  });
}

async function organizationCentre(): Promise<{ lat: number; lng: number }> {
  const view = (await readOrganizationDefaultView(getDb())) ?? FALLBACK_VIEW;
  return { lat: view.lat, lng: view.lng };
}
