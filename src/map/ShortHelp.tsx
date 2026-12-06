"use client";

import { Accordion, List, Modal, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconHelp } from "@tabler/icons-react";
import { IconButton } from "@/app/IconButton";
import type { MainView } from "./MainViewBar";

/** Eine Hauptansicht, das Raster des Hauptfensters oder die Raumansicht. */
export type HelpTopic = MainView | "grid" | "room";

/**
 * Je Ansicht wenige Sätze für seltene und neue Anwender: was man hier tut und
 * wo es geht. Kein Handbuch – was länger wird, gehört in die Oberfläche.
 */
export const SHORT_HELP: Record<
  HelpTopic,
  { title: string; points: string[] }
> = {
  grid: {
    title: "Aufteilung",
    points: [
      "Links die Einsatzmaske: ohne Auswahl der Rahmeneinsatz mit „Neuer Einsatz“, sonst der gewählte Einsatz.",
      "In der Mitte die Fahrzeuge: auf „Aktueller Einsatz“ oder auf einen Einsatz unten ziehen, um es zuzuweisen.",
      "Rechts die Reiter ETB und Stärke, mit Bereitstellungsraum auch „Bereitstellung“.",
      "Unten alle Einsätze; die Trennlinie darüber lässt sich ziehen.",
      "Die Karte steht im Kartenfenster („Karte“ oben holt es nach vorne).",
    ],
  },
  map: {
    title: "Lagekarte",
    points: [
      "Auf die Karte tippen zeigt den Standort mit Koordinaten; dort legt „Einsatz hier anlegen“ einen Einsatz an.",
      "„Kartenzeichen“: Zeichen wählen und auf die Karte tippen. „Bereiche“: Form wählen und zeichnen. „Ebenen“: KML-Dateien und Lagepläne einbinden.",
      "Die Suche findet Adressen, Koordinaten, What3Words und Objekte auf der Karte.",
      "Schloss: Die Karte springt nicht mehr von sich aus. Haus: zurück zum Standard-Ausschnitt.",
    ],
  },
  etb: {
    title: "ETB",
    points: [
      "Neuer Eintrag unten; Strg+Enter speichert.",
      "Von, An und Weg (Funk, Telefon …) gehören zum Eintrag; die zuletzt gewählten stehen bereit.",
      "Einträge lassen sich nicht löschen, nur über ⋯ korrigieren oder annullieren; frühere Fassungen bleiben sichtbar.",
      "„Automatische ausblenden“ zeigt nur die von Hand geschriebenen Einträge.",
    ],
  },
  strength: {
    title: "Stärke",
    points: [
      "Stellen sind Orte mit eigener Stärke, etwa eine UHS oder ein Bereitstellungsraum; „+ Stelle“ legt eine an.",
      "Eine Stelle antippen, um ihre Stärke zu melden (F/UF/E: Führer, Unterführer, Einsatzkräfte).",
      "Die Summe zählt alle Stellen; „Verlauf“ zeigt die früheren Meldungen.",
    ],
  },
  vehicles: {
    title: "Fahrzeuge",
    points: [
      "„Fahrzeug einsetzen“ holt ein Fahrzeug aus den Stammdaten in den Rahmeneinsatz.",
      "Der Status am Fahrzeug ändert den FMS-Status; ⋯ zum Zuweisen, für die Besatzung und zum Herauslösen.",
      "Häkchen oder Strg+Klick markiert Fahrzeuge; unten steht ihre Stärke, ohne Auswahl die aller.",
    ],
  },
  incidents: {
    title: "Einsätze",
    points: [
      "„Neuer Einsatz“ legt einen an; Pflicht ist nur die Bezeichnung.",
      "Rot ist unerledigt, blau läuft (Fahrzeug zugewiesen), grau ist abgeschlossen – wie die Nadeln auf der Karte.",
      "Einen Einsatz antippen für Angaben, Fahrzeuge und sein eigenes ETB.",
      "„Abschnitte …“ gliedert die Einsätze, etwa nach Ort.",
    ],
  },
  einteilung: {
    title: "Einteilung",
    points: [
      "Wer über den Registrierungs-QR kommt oder hier eingetragen wird, steht unter „Anwesend“.",
      "⋯ an der Person: einteilen in Führung, Fahrzeug, Trupp, UHS oder Bereitstellungsraum, mit Funktion und Stärke.",
      "Die Besatzung eines Fahrzeugs folgt seiner Einteilung; von Hand geändert bleibt sie, bis „aus Einteilung übernehmen“.",
      "Jede Einteilung und jeder Wechsel steht im technischen Einsatzprotokoll.",
    ],
  },
  staging: {
    title: "Bereitstellung",
    points: [
      "„Fahrzeug annehmen“ erfasst ein eintreffendes Fahrzeug; unbekannte kommen als Fremdfahrzeug dazu.",
      "„Abgang“ am Fahrzeug: an einen Einsatz, in einen anderen Raum, entlassen oder sonstiges.",
      "Eintreffen und Abgang stehen einzeln im ETB.",
      "Für das Smartphone im Raum: „Raumansicht öffnen“ an der Stelle unter „Stärke“.",
    ],
  },
  room: {
    title: "Bereitstellungsraum",
    points: [
      "„Fahrzeug annehmen“: Funkrufname und Fahrzeugart eintragen, der Rest ist freiwillig.",
      "„Abgang“ am Fahrzeug, wenn es den Raum verlässt: an einen Einsatz, in einen anderen Raum oder entlassen.",
      "Eintreffen und Abgang landen mit Uhrzeit im ETB; eine abweichende Zeit lässt sich eintragen.",
    ],
  },
};

/**
 * Knopf „?“ mit der Kurzhilfe: alle gezeigten Ansichten, die aktuelle
 * aufgeklappt und zuoberst.
 */
export function ShortHelp({
  topics,
  current,
}: {
  topics: HelpTopic[];
  current: HelpTopic;
}) {
  const [opened, dialog] = useDisclosure(false);
  const ordered = [
    ...topics.filter((t) => t === current),
    ...topics.filter((t) => t !== current),
  ];
  return (
    <>
      <IconButton
        label="Kurzhilfe"
        variant="subtle"
        color="gray"
        onClick={dialog.open}
      >
        <IconHelp size={20} />
      </IconButton>
      <Modal opened={opened} onClose={dialog.close} title="Kurzhilfe">
        {opened && (
          <Accordion defaultValue={current} variant="separated">
            {ordered.map((topic) => (
              <Accordion.Item key={topic} value={topic}>
                <Accordion.Control>{SHORT_HELP[topic].title}</Accordion.Control>
                <Accordion.Panel>
                  <List size="sm" spacing={6}>
                    {SHORT_HELP[topic].points.map((point) => (
                      <List.Item key={point}>
                        <Text size="sm" span>
                          {point}
                        </Text>
                      </List.Item>
                    ))}
                  </List>
                </Accordion.Panel>
              </Accordion.Item>
            ))}
          </Accordion>
        )}
      </Modal>
    </>
  );
}
