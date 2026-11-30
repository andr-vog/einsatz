"use client";

import {
  Button,
  Group,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { type FormEvent, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { formatDecimalDegrees, parseCoordinates } from "@/map/coordinates";
import { reportedAtFromTime } from "./incident";

/** Die Angaben eines Einsatzes, wie das Formular sie abgibt. */
export interface IncidentFormValues {
  title: string;
  keyword: string | null;
  address: string | null;
  reporter: string | null;
  /** Abweichender Meldezeitpunkt (ISO); ohne gilt die Anlagezeit. */
  reportedAt: string | null;
  /** Der Abschnitt, falls einer. */
  sectionId: string | null;
}

/**
 * Wo die Einsatzstelle liegt: keine, neu in der Kartenmitte, neu an einer
 * gefundenen Adresse oder ein vorhandenes Kartenzeichen.
 */
export type SiteChoice =
  | "none"
  | "new"
  | { lat: number; lng: number }
  | { mapSymbolId: string };

/** Ein Treffer der Adresssuche für die Einsatzstelle. */
export interface SiteHit {
  label: string;
  lat: number;
  lng: number;
}

/**
 * Was „Auf Karte suchen“ ergibt: ein Treffer oder ein Hinweis. Bei einer
 * What3Words-Adresse dazu der Ort zum Vermerken, etwa
 * „Mönckebergstraße 7, 20095 Hamburg (///gefüllt.kleiner.nachmittag)“.
 */
export type LocateResult =
  | { hit: SiteHit; what3words?: true; address?: string }
  | { error: string };

/** Ein Abschnitt zur Wahl. */
export interface SectionOption {
  id: string;
  name: string;
}

/** Ein Kartenzeichen zur Wahl als Einsatzstelle. */
export interface SiteOption {
  id: string;
  label: string;
}

/** Woher der Treffer von „Auf Karte suchen“ kommt. */
type FoundKind = "address" | "coordinate" | "what3words";

const FOUND_TEXT: Record<FoundKind, string> = {
  address: "Gefunden",
  coordinate: "Koordinate erkannt",
  what3words: "What3Words",
};

/** Die Wahl der Einsatzstelle am Treffer: beim Anlegen neu, beim Bearbeiten dorthin. */
const FOUND_OPTION: Record<"create" | "edit", Record<FoundKind, string>> = {
  create: {
    address: "Neues Zeichen an der gefundenen Adresse",
    coordinate: "Neues Zeichen an der Koordinate",
    what3words: "Neues Zeichen an der What3Words-Adresse",
  },
  edit: {
    address: "Einsatzstelle an die gefundene Adresse",
    coordinate: "Einsatzstelle an die Koordinate",
    what3words: "Einsatzstelle an die What3Words-Adresse",
  },
};

/** Ob ein Treffer bleibt, wenn der Ort danach geändert wird. */
function keepsOnEdit(
  found: SiteHit & { kind: FoundKind },
  initialPosition: { lat: number; lng: number } | undefined,
): boolean {
  return (
    found.kind === "what3words" ||
    (initialPosition !== undefined &&
      found.lat === initialPosition.lat &&
      found.lng === initialPosition.lng)
  );
}

const NONE = "none";
const NEW = "new";
const FOUND = "found";
const NO_SECTION = "";

/**
 * Anlegen und Bearbeiten eines Einsatzes. Beim Anlegen gibt es dazu einen
 * Freitext (erster Eintrag im ETB des Einsatzes) und die Wahl einer neuen
 * Einsatzstelle in der Kartenmitte. „Auf Karte suchen“ (beim Anlegen und
 * Bearbeiten) setzt die Einsatzstelle an den gefundenen Ort; ohne den Knopf
 * wird nichts gesucht. Eine Koordinate im Ort braucht keine Suche, eine
 * What3Words-Adresse wird aufgelöst und der Ort mit Straße und drei Wörtern
 * vermerkt.
 */
export function IncidentForm({
  initial,
  siteOptions,
  sections = [],
  currentSiteId,
  initialPosition,
  submitLabel,
  onLocate,
  onSubmit,
  onCancel,
}: {
  /** Beim Bearbeiten die bisherigen Angaben; beim Anlegen keine. */
  initial?: Omit<IncidentFormValues, "sectionId"> & {
    reportedTime: string;
    sectionId?: string | null;
  };
  siteOptions: SiteOption[];
  /** Die Abschnitte des Rahmeneinsatzes; ohne gibt es das Feld nicht. */
  sections?: SectionOption[];
  /** Beim Bearbeiten die bisherige Einsatzstelle. */
  currentSiteId?: string | null;
  /**
   * Beim Anlegen ein vorgegebener Punkt („Einsatz hier anlegen“): Ort und
   * neue Einsatzstelle stehen dann schon dort.
   */
  initialPosition?: { lat: number; lng: number };
  submitLabel: string;
  /** Sucht die Adresse auf der Karte; ohne gibt es den Knopf nicht. */
  onLocate?: (address: string) => Promise<LocateResult>;
  onSubmit: (
    values: IncidentFormValues & { site: SiteChoice; freeText: string | null },
  ) => Promise<ActionResult>;
  onCancel: () => void;
}) {
  const creating = initial === undefined;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [keyword, setKeyword] = useState(initial?.keyword ?? "");
  const [address, setAddress] = useState(
    initial?.address ??
      (initialPosition ? formatDecimalDegrees(initialPosition) : ""),
  );
  const [reporter, setReporter] = useState(initial?.reporter ?? "");
  const [reportedTime, setReportedTime] = useState(initial?.reportedTime ?? "");
  const [site, setSite] = useState<string>(
    creating ? (initialPosition ? FOUND : NONE) : (currentSiteId ?? NONE),
  );
  const [freeText, setFreeText] = useState("");
  const [sectionId, setSectionId] = useState(initial?.sectionId ?? NO_SECTION);
  // Ein Treffer der Adresssuche gilt nur für den gesuchten Text. Den Punkt
  // von „Einsatz hier anlegen“ und eine aufgelöste What3Words-Adresse hat
  // das Formular selbst in den Ort geschrieben: sie bleiben, wenn der Ort
  // danach geändert wird.
  const [found, setFound] = useState<(SiteHit & { kind: FoundKind }) | null>(
    initialPosition
      ? {
          label: formatDecimalDegrees(initialPosition),
          lat: initialPosition.lat,
          lng: initialPosition.lng,
          kind: "coordinate",
        }
      : null,
  );
  const [locateHint, setLocateHint] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  // Ohne (gültigen) Treffer: beim Anlegen die Kartenmitte, beim Bearbeiten
  // die bisherige Einsatzstelle.
  const withoutHit = creating ? NEW : (currentSiteId ?? NONE);

  const changeAddress = (value: string) => {
    setAddress(value);
    if (found && !keepsOnEdit(found, initialPosition)) {
      setFound(null);
      if (site === FOUND) setSite(withoutHit);
    }
    setLocateHint(null);
  };

  const locate = async () => {
    if (!onLocate || !address.trim()) return;
    const coordinate = parseCoordinates(address);
    if (coordinate) {
      setFound({
        label: formatDecimalDegrees(coordinate),
        ...coordinate,
        kind: "coordinate",
      });
      setSite(FOUND);
      setLocateHint(null);
      return;
    }
    setLocating(true);
    try {
      const result = await onLocate(address.trim());
      if ("hit" in result) {
        setFound({
          ...result.hit,
          kind: result.what3words ? "what3words" : "address",
        });
        // Der Vermerk mit Straße und What3Words-Adresse wird der Ort.
        if (result.address) setAddress(result.address);
        setSite(FOUND);
        setLocateHint(null);
      } else {
        setFound(null);
        if (site === FOUND) setSite(withoutHit);
        setLocateHint(result.error);
      }
    } finally {
      setLocating(false);
    }
  };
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
          site === NONE
            ? "none"
            : site === NEW
              ? "new"
              : site === FOUND && found
                ? { lat: found.lat, lng: found.lng }
                : { mapSymbolId: site },
        sectionId: sectionId || null,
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
        {sections.length > 0 && (
          <Select
            label="Abschnitt"
            allowDeselect={false}
            data={[
              { value: NO_SECTION, label: "Kein Abschnitt" },
              ...sections.map((s) => ({ value: s.id, label: s.name })),
            ]}
            value={sectionId}
            onChange={(value) => setSectionId(value ?? NO_SECTION)}
            comboboxProps={{ withinPortal: false }}
          />
        )}
        <TextInput
          label="Stichwort"
          value={keyword}
          onChange={(e) => setKeyword(e.currentTarget.value)}
        />
        <Group align="flex-end" gap="xs" wrap="nowrap">
          <TextInput
            label="Ort"
            placeholder="Adresse, Koordinate oder Beschreibung"
            value={address}
            onChange={(e) => changeAddress(e.currentTarget.value)}
            style={{ flex: 1 }}
          />
          {onLocate && (
            <Button
              variant="default"
              disabled={!address.trim()}
              loading={locating}
              onClick={locate}
            >
              Auf Karte suchen
            </Button>
          )}
        </Group>
        {found && (
          <Text size="sm" role="status">
            {FOUND_TEXT[found.kind]}: {found.label}
          </Text>
        )}
        {locateHint && (
          <Text size="sm" c="orange.8" role="status">
            {locateHint}
          </Text>
        )}
        <Select
          label="Einsatzstelle auf der Karte"
          allowDeselect={false}
          data={[
            { value: NONE, label: "Keine" },
            ...(creating
              ? [{ value: NEW, label: "Neues Zeichen in der Kartenmitte" }]
              : []),
            ...(found
              ? [
                  {
                    value: FOUND,
                    label:
                      FOUND_OPTION[creating ? "create" : "edit"][found.kind],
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
