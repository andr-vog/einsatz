import { renderLageansicht } from "./lageansicht";

/** Die Lageansicht eines Rahmeneinsatzes (Hauptfenster). */
export default async function LageansichtPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return renderLageansicht(id, "main");
}
