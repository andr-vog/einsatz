"use client";

import { Group, List, Menu, Radio, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useState } from "react";
import { beginAction } from "@/app/action-notification";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { IconButton } from "@/app/IconButton";
import {
  conflictState,
  type StartConflict,
  type StartDecisions,
} from "@/frame-operations/start-conflict";
import type { FrameOperationStatus } from "@/server/frame-operations/frame-operations";

export interface FrameOperationLifecycleActionsProps {
  name: string;
  status: FrameOperationStatus;
  /** Abgeschlossen, ohne je eröffnet worden zu sein; dann gibt es nichts mehr zu tun. */
  notConducted?: boolean;
  /** Die offenen Einsätze („E 1 …“), die der Abschluss mit abschließt. */
  openIncidents?: string[];
  /** Ob ein abgeschlossener sein Archiv-PDF schon hat. */
  hasArchive?: boolean;
  /**
   * Wer die Live-Verbindung der Lageansicht zuletzt verloren hat (ISO-Zeit):
   * Dort können offline geschriebene Einträge warten.
   */
  lostConnections?: { name: string; lostAt: string }[];
  /**
   * Nach dem Archiv kam noch ein Eintrag an (Nachtrag nach Abschluss), und
   * die neue Fassung ist nicht entstanden: „Archiv erzeugen“ holt sie nach.
   */
  archiveOutdated?: boolean;
  onClose: () => Promise<ActionResult>;
  /**
   * „Archiv per E-Mail senden“; ohne eingerichteten Versand fehlt es. Öffnet
   * sich auch gleich nach einem erfolgreichen Abschluss.
   */
  onMailArchive?: (() => void) | null;
  /** „Archiv erzeugen“, falls es beim Abschluss nicht entstanden ist. */
  onCreateArchive: () => Promise<ActionResult>;
  onOpenService: (decisions: StartDecisions) => Promise<ActionResult>;
  /**
   * Was beim „Dienst eröffnen“ noch in einem anderen laufenden Rahmeneinsatz
   * steckt; je Eintrag fragt der Dialog, ob es übernommen wird.
   */
  startConflicts?: StartConflict[];
  onMarkNotConducted: () => Promise<ActionResult>;
}

const berlinClock = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    timeStyle: "short",
  }).format(new Date(iso));

export function FrameOperationLifecycleActions({
  name,
  status,
  notConducted = false,
  openIncidents = [],
  hasArchive = false,
  lostConnections = [],
  archiveOutdated = false,
  onClose,
  onMailArchive = null,
  onCreateArchive,
  onOpenService,
  startConflicts = [],
  onMarkNotConducted,
}: FrameOperationLifecycleActionsProps) {
  const [closeConfirmOpen, closeConfirm] = useDisclosure(false);
  const [notConductedConfirmOpen, notConductedConfirm] = useDisclosure(false);
  const [openServiceConfirmOpen, openServiceConfirm] = useDisclosure(false);

  // Ein abgeschlossener ist endgültig; zu tun bleibt höchstens sein Archiv:
  // erzeugen, falls es fehlt oder ihm ein Nachtrag fehlt, oder per E-Mail
  // verschicken.
  const archiveMissing = !hasArchive || archiveOutdated;
  if (
    status === "closed" &&
    (notConducted || (!archiveMissing && !onMailArchive))
  )
    return null;

  // „Archiv erzeugen“ kann scheitern; der Grund kommt als Meldung, sonst
  // bliebe der Klick ohne sichtbare Folge.
  const createArchive = async () => {
    const report = beginAction({
      id: `archiv-erzeugen-${name}`,
      title: `Archiv für „${name}“`,
    });
    const result = await onCreateArchive();
    if (result.error) report(result.error);
  };

  const close = async () => {
    const result = await onClose();
    if (!result.error) onMailArchive?.();
    return result;
  };

  return (
    <>
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <IconButton
            variant="subtle"
            color="gray"
            label="Rahmeneinsatz-Aktionen"
          >
            ⋯
          </IconButton>
        </Menu.Target>
        <Menu.Dropdown>
          {status === "planned" && (
            <>
              <Menu.Item onClick={openServiceConfirm.open}>
                Dienst eröffnen
              </Menu.Item>
              <Menu.Item onClick={notConductedConfirm.open}>
                Nicht durchgeführt
              </Menu.Item>
            </>
          )}
          {status === "active" && (
            <Menu.Item onClick={closeConfirm.open}>Abschließen</Menu.Item>
          )}
          {status === "closed" && archiveMissing && (
            <Menu.Item onClick={() => void createArchive()}>
              Archiv erzeugen
            </Menu.Item>
          )}
          {status === "closed" && !archiveMissing && onMailArchive && (
            <Menu.Item onClick={onMailArchive}>
              Archiv per E-Mail senden
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>

      <ConfirmationModal
        opened={closeConfirmOpen}
        onClose={closeConfirm.close}
        title={`Rahmeneinsatz „${name}“ abschließen`}
        confirmLabel="Abschließen"
        onConfirm={close}
      >
        <Text>
          Der Abschluss ist endgültig: Danach lässt sich nichts mehr ändern, und
          das ETB samt technischem Protokoll wird als PDF/A archiviert. Alle
          Ansichtslinks dieses Rahmeneinsatzes werden gelöscht. Nur
          ETB-Einträge, die vor dem Abschluss offline erfasst wurden, kommen bis
          24 Stunden danach noch an; sie stehen als „nach Abschluss
          nachgetragen“ im ETB, und das Archiv bekommt eine neue Fassung.
        </Text>
        <Text mt="sm">
          Arbeitsplätze, die offline waren, vorher abgleichen lassen: Ihre
          wartenden ETB-Einträge stehen im Offline-Hinweis der Lageansicht.
        </Text>
        {lostConnections.length > 0 && (
          <Text mt="sm" c="orange">
            Live-Verbindung in den letzten 30 Minuten verloren und nicht zurück:{" "}
            {lostConnections
              .map((l) => `${l.name} (${berlinClock(l.lostAt)})`)
              .join(", ")}
          </Text>
        )}
        {openIncidents.length > 0 && (
          <>
            <Text mt="sm">
              Diese offenen Einsätze werden mit abgeschlossen, ihre Fahrzeuge
              kehren in den Pool zurück:
            </Text>
            <List size="sm">
              {openIncidents.map((label) => (
                <List.Item key={label}>{label}</List.Item>
              ))}
            </List>
          </>
        )}
      </ConfirmationModal>

      <OpenServiceConfirmation
        name={name}
        opened={openServiceConfirmOpen}
        onClose={openServiceConfirm.close}
        onConfirm={onOpenService}
        conflicts={startConflicts}
      />

      <ConfirmationModal
        opened={notConductedConfirmOpen}
        onClose={notConductedConfirm.close}
        title={`Dienst „${name}“ nicht durchgeführt`}
        confirmLabel="Nicht durchgeführt"
        onConfirm={onMarkNotConducted}
      >
        <Text>
          Die Vorbereitung wird abgeschlossen, ohne dass der Dienst eröffnet
          wird; ihre Ansichtslinks werden gelöscht. Sie bleibt lesbar, lässt
          sich nicht wieder öffnen und nicht löschen.
        </Text>
      </ConfirmationModal>
    </>
  );
}

/**
 * Die Rückfrage vor „Dienst eröffnen“, auch in der Kopfzeile der Lageansicht.
 * Steckt ein Fahrzeug oder ein Helfer der Vorbereitung noch in einem anderen
 * laufenden Rahmeneinsatz, fragt sie je Eintrag, ob er übernommen oder nicht
 * eingeplant wird (Andreas, 09.12.2026); eröffnet wird erst, wenn alles
 * entschieden ist.
 */
/** Je Eintrag: übernehmen oder nicht einplanen. */
type Choice = "takeOver" | "leave";

export function OpenServiceConfirmation({
  name,
  opened,
  onClose,
  onConfirm,
  conflicts = [],
}: {
  name: string;
  opened: boolean;
  onClose: () => void;
  onConfirm: (decisions: StartDecisions) => Promise<ActionResult>;
  conflicts?: StartConflict[];
}) {
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const confirm = async (): Promise<ActionResult> => {
    if (conflicts.some((c) => !choices[c.id])) {
      return {
        error: "Bitte für jedes Fahrzeug und jeden Helfer entscheiden.",
      };
    }
    const chosen = (choice: Choice) =>
      conflicts.filter((c) => choices[c.id] === choice).map((c) => c.id);
    return onConfirm({
      takeOver: chosen("takeOver"),
      leave: chosen("leave"),
      // Was gezeigt wurde: Hat es sich bis zum Eröffnen geändert, lehnt der Server ab.
      seen: Object.fromEntries(conflicts.map((c) => [c.id, conflictState(c)])),
    });
  };
  return (
    <ConfirmationModal
      opened={opened}
      onClose={onClose}
      title={`Dienst „${name}“ eröffnen`}
      confirmLabel="Dienst eröffnen"
      confirmColor="green"
      onConfirm={confirm}
    >
      <Text>
        Das ETB beginnt jetzt mit „Dienst eröffnet“. Ab dann gilt der
        Rahmeneinsatz als aktiv.
      </Text>
      {conflicts.length > 0 && (
        <Stack gap="sm" mt="md">
          <Text fw={500}>Noch in einem laufenden Rahmeneinsatz:</Text>
          {conflicts.map((c) => (
            <Radio.Group
              key={c.id}
              label={`${c.name} ist noch in „${c.elsewhere}“ (${c.detail}).`}
              value={choices[c.id] ?? null}
              onChange={(value) =>
                setChoices((all) => ({
                  ...all,
                  [c.id]: value as Choice,
                }))
              }
            >
              <Group mt={4}>
                <Radio value="takeOver" label={`In „${name}“ übernehmen`} />
                <Radio value="leave" label="Nicht einplanen" />
              </Group>
              {c.crew && c.crew.length > 0 && (
                <Text size="sm" c="dimmed" mt={4}>
                  Bei „übernehmen“ geht die Besatzung mit: {c.crew.join(", ")}
                </Text>
              )}
            </Radio.Group>
          ))}
        </Stack>
      )}
    </ConfirmationModal>
  );
}
