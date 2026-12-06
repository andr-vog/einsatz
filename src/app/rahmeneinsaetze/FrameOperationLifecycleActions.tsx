"use client";

import { List, Menu, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { IconButton } from "@/app/IconButton";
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
  onClose: () => Promise<ActionResult>;
  /**
   * „Archiv per E-Mail senden“; ohne eingerichteten Versand fehlt es. Öffnet
   * sich auch gleich nach einem erfolgreichen Abschluss.
   */
  onMailArchive?: (() => void) | null;
  /** „Archiv erzeugen“, falls es beim Abschluss nicht entstanden ist. */
  onCreateArchive: () => Promise<ActionResult>;
  onOpenService: () => Promise<ActionResult>;
  onMarkNotConducted: () => Promise<ActionResult>;
}

export function FrameOperationLifecycleActions({
  name,
  status,
  notConducted = false,
  openIncidents = [],
  hasArchive = false,
  onClose,
  onMailArchive = null,
  onCreateArchive,
  onOpenService,
  onMarkNotConducted,
}: FrameOperationLifecycleActionsProps) {
  const [closeConfirmOpen, closeConfirm] = useDisclosure(false);
  const [notConductedConfirmOpen, notConductedConfirm] = useDisclosure(false);
  const [openServiceConfirmOpen, openServiceConfirm] = useDisclosure(false);

  // Ein abgeschlossener ist endgültig; zu tun bleibt höchstens sein Archiv:
  // erzeugen, falls es fehlt, oder per E-Mail verschicken.
  if (status === "closed" && (notConducted || (hasArchive && !onMailArchive)))
    return null;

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
          {status === "closed" && !hasArchive && (
            <Menu.Item onClick={() => onCreateArchive()}>
              Archiv erzeugen
            </Menu.Item>
          )}
          {status === "closed" && hasArchive && onMailArchive && (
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
          Der Abschluss ist endgültig: Danach lässt sich nichts mehr eintragen
          oder ändern, und das ETB samt technischem Protokoll wird als PDF/A
          archiviert. Alle Ansichtslinks dieses Rahmeneinsatzes werden gelöscht.
        </Text>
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

/** Die Rückfrage vor „Dienst eröffnen“, auch in der Kopfzeile der Lageansicht. */
export function OpenServiceConfirmation({
  name,
  opened,
  onClose,
  onConfirm,
}: {
  name: string;
  opened: boolean;
  onClose: () => void;
  onConfirm: () => Promise<ActionResult>;
}) {
  return (
    <ConfirmationModal
      opened={opened}
      onClose={onClose}
      title={`Dienst „${name}“ eröffnen`}
      confirmLabel="Dienst eröffnen"
      confirmColor="green"
      onConfirm={onConfirm}
    >
      <Text>
        Das ETB beginnt jetzt mit „Dienst eröffnet“. Ab dann gilt der
        Rahmeneinsatz als aktiv.
      </Text>
    </ConfirmationModal>
  );
}
