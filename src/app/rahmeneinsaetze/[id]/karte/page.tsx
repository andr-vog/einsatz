import { renderLageansicht } from "../lageansicht";

/**
 * Das Kartenfenster eines Rahmeneinsatzes (Spezifikation 17): nur die
 * Lagekarte mit allen Bearbeitungsfunktionen, gekoppelt an das Hauptfenster
 * desselben Rechners. Dieselben Rechte wie die Lageansicht.
 */
export default async function KartenfensterPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return renderLageansicht(id, "map");
}
