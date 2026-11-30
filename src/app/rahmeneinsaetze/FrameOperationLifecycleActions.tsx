"use client";

import { ActionIcon, List, Menu, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import type { FrameOperationStatus } from "@/server/frame-operations/frame-operations";

export interface FrameOperationLifecycleActionsProps {
  name: string;
  status: FrameOperationStatus;
  /** Abgeschlossen, ohne je eröffnet worden zu sein; dann gibt es nichts mehr zu tun. */
  notConducted?: boolean;
  /** Die offenen Einsätze („E 1 …“), die der Abschluss mit abschließt. */
  openIncidents?: string[];
  onClose: () => Promise<ActionResult>;
  onReopen: () => Promise<ActionResult>;
  onOpenService: () => Promise<ActionResult>;
  onMarkNotConducted: () => Promise<ActionResult>;
}

export function FrameOperationLifecycleActions({
  name,
  status,
  notConducted = false,
  openIncidents = [],
  onClose,
  onReopen,
  onOpenService,
  onMarkNotConducted,
}: FrameOperationLifecycleActionsProps) {
  const [closeConfirmOpen, closeConfirm] = useDisclosure(false);
  const [notConductedConfirmOpen, notConductedConfirm] = useDisclosure(false);
  const [openServiceConfirmOpen, openServiceConfirm] = useDisclosure(false);

  if (status === "closed" && notConducted) return null;

  return (
    <>
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label="Rahmeneinsatz-Aktionen"
          >
            ⋯
          </ActionIcon>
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
          {status === "closed" && (
            <Menu.Item onClick={() => onReopen()}>Wieder öffnen</Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>

      <ConfirmationModal
        opened={closeConfirmOpen}
        onClose={closeConfirm.close}
        title={`Rahmeneinsatz „${name}“ abschließen`}
        confirmLabel="Abschließen"
        onConfirm={onClose}
      >
        <Text>
          Dabei werden alle Ansichtslinks dieses Rahmeneinsatzes gelöscht. Sie
          funktionieren auch nach „Wieder öffnen“ nicht mehr.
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
