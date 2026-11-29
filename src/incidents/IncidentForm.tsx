"use client";

import {
  Button,
  Group,
  Select,
  Stack,
  Textarea,
  TextInput,
} from "@mantine/core";
import { type FormEvent, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { reportedAtFromTime } from "./incident";

/** Die Angaben eines Einsatzes, wie das Formular sie abgibt. */
export interface IncidentFormValues {
  title: string;
  keyword: string | null;
  address: string | null;
  reporter: string | null;
  /** Abweichender Meldezeitpunkt (ISO); ohne gilt die Anlagezeit. */
  reportedAt: string | null;
}

/** Wo die Einsatzstelle liegt: keine, neu in der Kartenmitte, ein Kartenzeichen. */
export type SiteChoice = "none" | "new" | { mapSymbolId: string };

/** Ein Kartenzeichen zur Wahl als Einsatzstelle. */
export interface SiteOption {
  id: string;
  label: string;
}

const NONE = "none";
const NEW = "new";

/**
 * Anlegen und Bearbeiten eines Einsatzes. Beim Anlegen gibt es dazu einen
 * Freitext (erster Eintrag im ETB des Einsatzes) und die Wahl einer neuen
 * Einsatzstelle in der Kartenmitte.
 */
export function IncidentForm({
  initial,
  siteOptions,
  currentSiteId,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  /** Beim Bearbeiten die bisherigen Angaben; beim Anlegen keine. */
  initial?: IncidentFormValues & { reportedTime: string };
  siteOptions: SiteOption[];
  /** Beim Bearbeiten die bisherige Einsatzstelle. */
  currentSiteId?: string | null;
  submitLabel: string;
  onSubmit: (
    values: IncidentFormValues & { site: SiteChoice; freeText: string | null },
  ) => Promise<ActionResult>;
  onCancel: () => void;
}) {
  const creating = initial === undefined;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [keyword, setKeyword] = useState(initial?.keyword ?? "");
  const [address, setAddress] = useState(initial?.address ?? "");
  const [reporter, setReporter] = useState(initial?.reporter ?? "");
  const [reportedTime, setReportedTime] = useState(initial?.reportedTime ?? "");
  const [site, setSite] = useState<string>(
    creating ? NONE : (currentSiteId ?? NONE),
  );
  const [freeText, setFreeText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await onSubmit({
        title,
        keyword: keyword || null,
        address: address || null,
        reporter: reporter || null,
        // Unverändert bleibt der bisherige Zeitpunkt, auch von gestern.
        reportedAt:
          initial && reportedTime === initial.reportedTime
            ? initial.reportedAt
            : reportedAtFromTime(reportedTime, new Date()),
        site:
          site === NONE ? "none" : site === NEW ? "new" : { mapSymbolId: site },
        freeText: freeText || null,
      });
      setError(result.error ?? null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <Stack gap="sm">
        <ErrorAlert error={error} onClose={() => setError(null)} />
        <TextInput
          label="Bezeichnung"
          placeholder="z. B. Verletzter Läufer km 23"
          required
          data-autofocus
          value={title}
          onChange={(e) => setTitle(e.currentTarget.value)}
        />
        <TextInput
          label="Stichwort"
          value={keyword}
          onChange={(e) => setKeyword(e.currentTarget.value)}
        />
        <TextInput
          label="Ort"
          placeholder="Adresse oder Beschreibung"
          value={address}
          onChange={(e) => setAddress(e.currentTarget.value)}
        />
        <Select
          label="Einsatzstelle auf der Karte"
          allowDeselect={false}
          data={[
            { value: NONE, label: "Keine" },
            ...(creating
              ? [
                  {
                    value: NEW,
                    label:
                      "Neues Zeichen an der Adresse, sonst in der Kartenmitte",
                  },
                ]
              : []),
            ...siteOptions.map((o) => ({ value: o.id, label: o.label })),
          ]}
          value={site}
          onChange={(value) => setSite(value ?? NONE)}
          comboboxProps={{ withinPortal: false }}
        />
        <TextInput
          label="Melder"
          value={reporter}
          onChange={(e) => setReporter(e.currentTarget.value)}
        />
        <TextInput
          type="time"
          label="Gemeldet um"
          description={
            creating
              ? "Nur bei Nachtragung; sonst gilt die Anlagezeit."
              : undefined
          }
          value={reportedTime}
          onChange={(e) => setReportedTime(e.currentTarget.value)}
        />
        {creating && (
          <Textarea
            label="Freitext"
            description="Wird der erste Eintrag im ETB des Einsatzes."
            rows={3}
            value={freeText}
            onChange={(e) => setFreeText(e.currentTarget.value)}
          />
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onCancel} disabled={busy}>
            Abbrechen
          </Button>
          <Button type="submit" loading={busy}>
            {submitLabel}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
