"use client";

import {
  type MantineColorScheme,
  Menu,
  useMantineColorScheme,
} from "@mantine/core";
import { useMounted } from "@mantine/hooks";
import {
  IconCheck,
  IconDeviceDesktop,
  IconMoon,
  IconSun,
} from "@tabler/icons-react";
import { IconButton } from "./IconButton";

/** Die drei Möglichkeiten der Darstellung (Spezifikation 25). */
const CHOICES: { value: MantineColorScheme; label: string }[] = [
  { value: "auto", label: "Automatisch" },
  { value: "light", label: "Hell" },
  { value: "dark", label: "Dunkel" },
];

function SchemeIcon({ scheme }: { scheme: MantineColorScheme }) {
  if (scheme === "dark") return <IconMoon size={16} />;
  if (scheme === "light") return <IconSun size={16} />;
  return <IconDeviceDesktop size={16} />;
}

/**
 * Die Einträge „Automatisch / Hell / Dunkel“ für ein bestehendes Menü (z. B.
 * das ⋮-Menü der Lageansicht). Gemerkt wird je Gerät (localStorage).
 */
export function ColorSchemeMenuItems() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  return (
    <>
      <Menu.Label>Darstellung</Menu.Label>
      {CHOICES.map(({ value, label }) => (
        <Menu.Item
          key={value}
          leftSection={<SchemeIcon scheme={value} />}
          rightSection={
            colorScheme === value ? <IconCheck size={14} aria-hidden /> : null
          }
          aria-current={colorScheme === value ? "true" : undefined}
          onClick={() => setColorScheme(value)}
        >
          {label}
        </Menu.Item>
      ))}
    </>
  );
}

/** Ein Knopf mit Menü „Darstellung“: Automatisch, Hell oder Dunkel. */
export function ColorSchemeControl({
  size = "md",
}: {
  size?: "sm" | "md" | "lg";
}) {
  const { colorScheme } = useMantineColorScheme();
  // Der Server kennt die Wahl am Gerät nicht; bis zum Einhängen zeigt der
  // Knopf deshalb wie dort „Automatisch“, sonst passt das HTML nicht.
  const mounted = useMounted();
  return (
    <Menu position="top-end">
      <Menu.Target>
        <IconButton
          variant="subtle"
          color="gray"
          size={size}
          label="Darstellung"
        >
          <SchemeIcon scheme={mounted ? colorScheme : "auto"} />
        </IconButton>
      </Menu.Target>
      <Menu.Dropdown>
        <ColorSchemeMenuItems />
      </Menu.Dropdown>
    </Menu>
  );
}
