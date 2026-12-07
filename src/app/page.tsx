import { redirect } from "next/navigation";
import { GeneralMapView } from "@/map/GeneralMapView";
import { requireUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { loadGeneralMap } from "./general-map";

/**
 * Die Startseite: die Lagekarte, auch ohne laufenden Einsatz. Sie zeigt keine
 * Einsatzobjekte, nur Karte, Suche und Standortanzeige; jede Rolle der vollen
 * Anwendung darf sie sehen. In laufende Einsätze (Mitarbeit nur
 * zugewiesene) und zur Übersicht geht es von hier aus; Admin und Führung
 * legen hier auch einen Einsatz an. Am PC wechselt ein neuer Tab gleich zur
 * Lageführung (`start-choice.ts`). Ein Helfer beginnt immer bei „Mein Dienst“,
 * auch wenn er in der Führung eingeteilt ist; von dort geht es in die Lage.
 */
export default async function Home() {
  const user = await requireUser();
  if (user.role === "helfer") redirect("/h");
  return <GeneralMapView {...(await loadGeneralMap(getDb(), user))} />;
}
