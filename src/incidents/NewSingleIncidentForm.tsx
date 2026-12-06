"use client";

import type { ActionResult } from "@/app/action-result";
import { IncidentForm, type LocateResult } from "./IncidentForm";

/** Was „Einsatz anlegen“ an den Server gibt. */
export interface NewSingleIncident {
  title: string;
  keyword: string | null;
  address: string | null;
  reporter: string | null;
  reportedAt: string | null;
  /** Neu in der Mitte des Organisations-Ausschnitts (`"new"`) oder an einer gefundenen Adresse. */
  site: { lat: number; lng: number } | "new" | null;
  freeText: string | null;
}

/**
 * „Einsatz anlegen“ für einen Einzeleinsatz: das Formular eines neuen
 * Einsatzes, ohne Abschnitt und ohne vorhandene Kartenzeichen. Mit
 * `initialPosition` („Einsatz hier anlegen“ auf der Lagekarte) steht die
 * Einsatzstelle schon an diesem Punkt.
 */
export function NewSingleIncidentForm({
  onCreate,
  onLocate,
  onCancel,
  initialPosition,
}: {
  onCreate: (incident: NewSingleIncident) => Promise<ActionResult>;
  onLocate: (address: string) => Promise<LocateResult>;
  onCancel: () => void;
  initialPosition?: { lat: number; lng: number };
}) {
  return (
    <IncidentForm
      siteOptions={[]}
      initialPosition={initialPosition}
      submitLabel="Einsatz anlegen"
      onLocate={onLocate}
      onCancel={onCancel}
      onSubmit={({ site, sectionId: _, ...values }) =>
        onCreate({
          ...values,
          site:
            site === "none"
              ? null
              : site === "new" || "lat" in site
                ? site
                : null,
        })
      }
    />
  );
}
