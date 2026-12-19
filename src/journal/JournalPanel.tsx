"use client";

import { Checkbox, Group, Select, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { type Ref, useEffect, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { EntryForm, type PresetRoute } from "@/journal/EntryForm";
import { DEFAULT_CHANNEL } from "@/journal/EntryRouteFields";
import {
  correspondentKey,
  type EntryContent,
  NO_ROUTE,
  sameCorrespondent,
} from "@/journal/entry-route";
import { isAutomaticEntry } from "@/journal/entry-type";
import {
  JournalEntry,
  type JournalEntryView,
  shownNumber,
} from "@/journal/JournalEntry";
import type { JournalTarget } from "@/journal/offline-queue";
import { QueuedJournalEntry } from "@/journal/QueuedJournalEntry";
import { useEntryRouteMemory } from "@/journal/useEntryRouteMemory";
import {
  type AddJournalEntry,
  useOfflineJournal,
} from "@/journal/useOfflineJournal";
import { SHOW_END, useScrollToEnd } from "@/journal/useScrollToEnd";

/**
 * Das ETB ist taktisch, Gesundheitsdaten gehören ins Patientenprotokoll
 * (Spezifikation 20, Grundsatz; Spezifikation 27): Was hier steht, landet im
 * Archiv-PDF, in der Sicherung und bleibt nach einer Korrektur als Fassung.
 */
export const NO_PATIENT_DATA =
  "Keine Patientendaten ins ETB – dafür gibt es das Patientenprotokoll.";

const SAVE_ERROR = "Speichern fehlgeschlagen. Bitte erneut versuchen.";

export interface JournalPanelProps {
  /** Das ETB: Rahmeneinsatz oder Einsatz (Schlüssel für Merkliste und Warteschlange). */
  frameOperationId: string;
  /** Wohin ein neuer Eintrag geht; ein wartender behält es bis zum Nachsenden. */
  target: JournalTarget;
  entries: JournalEntryView[];
  /** Die Werte für Von und An eines neuen Eintrags und einer Korrektur. */
  correspondents: string[];
  /** Ein neuer Eintrag; `device` trägt die Gerätedaten des Offline-Modus. */
  onAdd: AddJournalEntry;
  /**
   * Der angemeldete Name: Mit ihm wartet ein neuer Eintrag ohne Verbindung auf
   * dem Gerät und geht nach, sobald das Netz zurück ist (Offline-Modus).
   */
  offlineAuthor?: string;
  onCorrect: (id: string, content: EntryContent) => Promise<ActionResult>;
  onAnnul: (id: string) => Promise<ActionResult>;
  newEntryRef?: Ref<HTMLTextAreaElement>;
  /** Wird das ETB sichtbar, zeigt es den letzten Eintrag. */
  visible: boolean;
  /** Nur lesen (das ETB eines abgeschlossenen Einsatzes): kein neuer Eintrag, keine Korrektur. */
  readOnly?: boolean;
}

const NEW_ENTRY: EntryContent = {
  text: "",
  ...NO_ROUTE,
  channel: DEFAULT_CHANNEL,
};

export function JournalPanel({
  frameOperationId,
  target,
  entries,
  correspondents,
  onAdd,
  offlineAuthor,
  onCorrect,
  onAnnul,
  newEntryRef,
  visible,
  readOnly = false,
}: JournalPanelProps) {
  const [hideAuto, setHideAuto] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [annulTarget, setAnnulTarget] = useState<JournalEntryView | null>(null);
  const [annulConfirmationOpen, annulConfirmation] = useDisclosure(false);
  const [newEntryError, setNewEntryError] = useState<string | null>(null);
  // Je Eintrag: Ein Speichern kann enden, wenn schon eine andere Korrektur offen ist.
  const [correctionError, setCorrectionError] = useState<{
    entryId: string;
    message: string;
  } | null>(null);
  const [partner, setPartner] = useState<string | null>(null);
  const [presetRoute, setPresetRoute] = useState<PresetRoute>();
  const memory = useEntryRouteMemory(frameOperationId);
  const offline = useOfflineJournal(
    frameOperationId,
    target,
    offlineAuthor,
    onAdd,
  );

  const shown = entries.filter(
    (e) =>
      !(hideAuto && isAutomaticEntry(e.type)) &&
      (partner === null ||
        sameCorrespondent(partner, e.sender) ||
        sameCorrespondent(partner, e.recipient)),
  );

  const reply = (entry: JournalEntryView) =>
    setPresetRoute((current) => ({
      route: {
        sender: entry.recipient,
        recipient: entry.sender,
        channel: entry.channel,
      },
      seq: (current?.seq ?? 0) + 1,
    }));
  const scroll = useScrollToEnd(visible, entries.at(-1)?.id);

  // Am Handy steht die Meldung mit „Eintrag hinzufügen" darunter im Bild.
  useEffect(() => {
    if (newEntryError) scroll.newEntryRef.current?.scrollIntoView(SHOW_END);
  }, [newEntryError, scroll.newEntryRef]);

  const addEntry = async (content: EntryContent) => {
    try {
      const { error } = await offline.add(content);
      if (error) {
        setNewEntryError(error);
        return false;
      }
      memory.remember(content);
      setNewEntryError(null);
      scroll.scrollToEnd();
      return true;
    } catch {
      setNewEntryError(SAVE_ERROR);
      return false;
    }
  };

  const correctEditedEntry = async (content: EntryContent) => {
    const entryId = editingId;
    if (entryId === null) return false;
    try {
      const { error } = await onCorrect(entryId, content);
      if (error) {
        setCorrectionError({ entryId, message: error });
        return false;
      }
      setEditingId((current) => (current === entryId ? null : current));
      return true;
    } catch {
      setCorrectionError({ entryId, message: SAVE_ERROR });
      return false;
    }
  };

  // Die Meldung steht nur in der offenen Korrektur; jede beginnt ohne.
  const openCorrection = (id: string) => {
    setEditingId(id);
    setCorrectionError(null);
  };

  const openAnnulConfirmation = (entry: JournalEntryView) => {
    setAnnulTarget(entry);
    annulConfirmation.open();
  };

  // Die journal-*-Klassen tragen das Desktop-Layout der Seitenleiste
  // (situation-workspace.css): nur die Liste scrollt, das Feld steht fest.
  return (
    // Lange Wörter umbrechen statt waagerecht zu scrollen (360 px).
    <Stack className="journal-panel" style={{ overflowWrap: "break-word" }}>
      <Group gap="sm" justify="space-between">
        <Checkbox
          label="Automatische ausblenden"
          checked={hideAuto}
          onChange={(e) => setHideAuto(e.currentTarget.checked)}
        />
        <Select
          size="xs"
          aria-label="Gesprächspartner"
          placeholder="Gesprächspartner"
          searchable
          clearable
          clearButtonProps={{ "aria-label": "Filter aufheben" }}
          data={partnersOf(entries, correspondents)}
          value={partner}
          onChange={setPartner}
          w={180}
        />
      </Group>

      <Stack gap="sm" className="journal-entries">
        {hideAuto && shown.length === 0 && entries.length > 0 && (
          <Text c="dimmed" size="sm">
            Nur automatische Einträge. Zum Zeigen „Automatische ausblenden“
            abwählen.
          </Text>
        )}
        {shown.map((entry) => (
          <JournalEntry
            key={entry.id}
            entry={entry}
            readOnly={readOnly}
            onOpenCorrection={() => openCorrection(entry.id)}
            onOpenAnnulConfirmation={() => openAnnulConfirmation(entry)}
            onReply={() => reply(entry)}
            correction={
              editingId === entry.id && (
                <EntryForm
                  label="Korrektur"
                  initial={entry}
                  compact
                  correspondents={correspondents}
                  lastUsed={memory.remembered}
                  submitLabel="Speichern"
                  onSubmit={correctEditedEntry}
                  onCancel={() => setEditingId(null)}
                  error={
                    correctionError?.entryId === entry.id
                      ? correctionError.message
                      : null
                  }
                  onDismissError={() => setCorrectionError(null)}
                />
              )
            }
          />
        ))}
        {/* Auch im abgeschlossenen ETB: Ein abgewiesener Eintrag bleibt sichtbar. */}
        {offline.waiting.map((queued) => (
          <QueuedJournalEntry
            key={queued.device.id}
            entry={queued}
            signedIn={offlineAuthor}
            onDiscard={() => offline.discard(queued.device.id)}
          />
        ))}
        {/* Deckt die letzten 8 px der Liste ab: Am Ende gescrollt fehlen dem
            Rand sonst Bruchteile eines Pixels, und es gilt nicht als „am Ende".
            Ohne flexShrink schrumpft er in der scrollenden Liste (Desktop) auf 0. */}
        <div
          ref={scroll.endRef}
          style={{ height: 8, marginTop: -8, flexShrink: 0 }}
        />
      </Stack>

      <div className="journal-new-entry" ref={scroll.newEntryRef}>
        {!readOnly && (
          <EntryForm
            label="Neuer Eintrag"
            placeholder="Ereignis festhalten …"
            hint={NO_PATIENT_DATA}
            textRef={newEntryRef}
            initial={NEW_ENTRY}
            correspondents={correspondents}
            lastUsed={memory.remembered}
            presetChannel={memory.remembered.channel}
            presetRoute={presetRoute}
            submitLabel="Eintrag hinzufügen"
            onSubmit={addEntry}
            error={newEntryError}
            onDismissError={() => setNewEntryError(null)}
          />
        )}
      </div>

      {annulTarget && (
        <ConfirmationModal
          opened={annulConfirmationOpen}
          onClose={annulConfirmation.close}
          title={`Eintrag #${shownNumber(annulTarget)} annullieren`}
          confirmLabel="Annullieren"
          onConfirm={() => onAnnul(annulTarget.id)}
        >
          <Text>
            Der Eintrag bleibt durchgestrichen im Einsatztagebuch stehen. Das
            lässt sich nicht rückgängig machen.
          </Text>
        </ConfirmationModal>
      )}
    </Stack>
  );
}

/**
 * Von und An der gültigen Einträge, je Gesprächspartner einmal, in der
 * Schreibweise der Gesprächspartner des Rahmeneinsatzes, sonst der ersten.
 */
function partnersOf(
  entries: JournalEntryView[],
  correspondents: string[],
): string[] {
  const partners = new Map<string, string>();
  for (const e of entries) {
    if (e.state !== "gueltig") continue;
    for (const party of [e.sender, e.recipient]) {
      if (!party) continue;
      const key = correspondentKey(party);
      if (partners.has(key)) continue;
      partners.set(
        key,
        correspondents.find((c) => correspondentKey(c) === key) ?? party,
      );
    }
  }
  return [...partners.values()].toSorted((a, b) =>
    a.localeCompare(b, "de", { sensitivity: "base" }),
  );
}
