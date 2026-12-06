"use client";

import { Card, SimpleGrid, Stack, Text, UnstyledButton } from "@mantine/core";
import Link from "next/link";

/** Ein Bereich der Datenversorgung. */
interface Entry {
  href: string;
  title: string;
  text: string;
}

const ENTRIES: Entry[] = [
  {
    href: "/admin/stammdaten",
    title: "Stammdaten",
    text: "Fahrzeuge, Fahrzeugtypen, Standardausschnitt",
  },
  {
    href: "/admin/helfer",
    title: "Helfer",
    text: "Helfer vorab anlegen und einladen",
  },
  {
    href: "/admin/users",
    title: "Nutzerverwaltung",
    text: "Konten, Rollen, Passkeys und Sperren",
  },
  {
    href: "/admin/einstellungen",
    title: "Einstellungen",
    text: "Zwei-Faktor-Pflicht, Schlüssel für What3Words und Traccar",
  },
  {
    href: "/admin/patientenprotokoll",
    title: "Patientenprotokoll",
    text: "Feldkatalog und Vorlagen",
  },
  {
    href: "/admin/uebungen",
    title: "Übungen",
    text: "Übungen und Tests vollständig löschen",
  },
  {
    href: "/admin/systemprotokoll",
    title: "Systemprotokoll",
    text: "Anmeldungen, Konten und Stammdaten im Verlauf",
  },
  {
    href: "/admin/aktualisierung",
    title: "Aktualisierung",
    text: "Neue Version der App einspielen",
  },
];

const DISCLOSURE: Entry = {
  href: "/patientenauskunft",
  title: "Patientenauskunft",
  text: "Auskunft über gespeicherte Patientenprotokolle",
};

/**
 * Die Datenversorgung für Admins: die Bereiche der Verwaltung an einem Ort,
 * erreichbar von der Lageführung.
 */
export function DataSupply({
  patientDisclosure,
}: {
  /** Ob das Patientenprotokoll eingeschaltet ist (dann mit Patientenauskunft). */
  patientDisclosure: boolean;
}) {
  const entries = patientDisclosure ? [...ENTRIES, DISCLOSURE] : ENTRIES;
  return (
    <SimpleGrid
      component="nav"
      aria-label="Datenversorgung"
      cols={{ base: 1, sm: 2, md: 3 }}
      spacing="md"
    >
      {entries.map((entry) => (
        <UnstyledButton key={entry.href} component={Link} href={entry.href}>
          <Card withBorder padding="md" h="100%">
            <Stack gap={4}>
              <Text fw={700}>{entry.title}</Text>
              <Text size="sm" c="dimmed">
                {entry.text}
              </Text>
            </Stack>
          </Card>
        </UnstyledButton>
      ))}
    </SimpleGrid>
  );
}
