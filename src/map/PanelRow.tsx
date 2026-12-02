import { Group, Text, UnstyledButton } from "@mantine/core";
import { IconCopy, IconPencil } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { IconButton } from "@/app/IconButton";

/**
 * Eine Zeile im Kartenzeichen- bzw. Bereichs-Panel: ein Tap auf die Zeile
 * springt auf der Karte hin, der Stift öffnet die Bearbeitung, und – wo die
 * Zeile `onCopy` bekommt – „Kopieren" daneben.
 */
export function PanelRow({
  icon,
  name,
  beforeName,
  meta,
  onJump,
  onEdit,
  onCopy,
}: {
  icon: ReactNode;
  name: string;
  /** Unmittelbar vor dem Namen, etwa der Live-Punkt. */
  beforeName?: ReactNode;
  meta: ReactNode;
  onJump: () => void;
  onEdit: () => void;
  onCopy?: () => void;
}) {
  return (
    <Group gap="xs" wrap="nowrap" className="panel-row">
      <UnstyledButton
        p={6}
        onClick={onJump}
        style={{
          flex: 1,
          minWidth: 0,
          borderRadius: "var(--mantine-radius-sm)",
        }}
      >
        <Group gap="xs" wrap="nowrap">
          {icon}
          <Text size="sm" style={{ flex: 1, minWidth: 0 }} truncate>
            {beforeName}
            {name}
          </Text>
          {meta}
        </Group>
      </UnstyledButton>
      <IconButton
        variant="subtle"
        color="gray"
        label={`${name} bearbeiten`}
        onClick={onEdit}
      >
        <IconPencil size={18} />
      </IconButton>
      {onCopy && (
        <IconButton
          variant="subtle"
          color="gray"
          label={`${name} kopieren`}
          onClick={onCopy}
        >
          <IconCopy size={18} />
        </IconButton>
      )}
    </Group>
  );
}
