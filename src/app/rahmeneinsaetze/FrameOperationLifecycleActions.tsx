"use client";

import { ActionIcon, Menu, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";

export interface FrameOperationLifecycleActionsProps {
  name: string;
  status: "active" | "closed";
  onClose: () => Promise<ActionResult>;
  onReopen: () => Promise<ActionResult>;
}

export function FrameOperationLifecycleActions({
  name,
  status,
  onClose,
  onReopen,
}: FrameOperationLifecycleActionsProps) {
  const [closeConfirmOpen, closeConfirm] = useDisclosure(false);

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
          {status === "active" ? (
            <Menu.Item onClick={closeConfirm.open}>Abschließen</Menu.Item>
          ) : (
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
      </ConfirmationModal>
    </>
  );
}
