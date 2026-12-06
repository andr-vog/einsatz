"use client";

import { UnstyledButton } from "@mantine/core";
import {
  IconAlertTriangle,
  IconAmbulance,
  IconMap,
  IconNotebook,
  IconTruckLoading,
  IconUserCheck,
  IconUsersGroup,
} from "@tabler/icons-react";
import "./main-view-bar.css";

export type MainView =
  | "map"
  | "etb"
  | "strength"
  | "vehicles"
  | "incidents"
  | "staging"
  | "einteilung";

const ITEMS: { view: MainView; label: string; Icon: typeof IconMap }[] = [
  { view: "map", label: "Lagekarte", Icon: IconMap },
  { view: "etb", label: "ETB", Icon: IconNotebook },
  { view: "strength", label: "Stärke", Icon: IconUsersGroup },
  { view: "vehicles", label: "Fahrzeuge", Icon: IconAmbulance },
  { view: "incidents", label: "Einsätze", Icon: IconAlertTriangle },
  // Nur als Reiter im Raster und nur, wenn es einen Bereitstellungsraum gibt.
  { view: "staging", label: "Bereitstellung", Icon: IconTruckLoading },
  // Nur für Admin und Führung (Spezifikation 24).
  { view: "einteilung", label: "Einteilung", Icon: IconUserCheck },
];

export function MainViewBar({
  activeView,
  onSelect,
  newEtbEntries,
  withoutIncidents = false,
  withoutMap = false,
  withAssignment = false,
  views,
}: {
  activeView: MainView;
  onSelect: (view: MainView) => void;
  newEtbEntries: number;
  /** Im Einzeleinsatz gibt es den Hauptbereich „Einsätze“ nicht. */
  withoutIncidents?: boolean;
  /** Steht die Karte in einem eigenen Kartenfenster, fehlt „Lagekarte“. */
  withoutMap?: boolean;
  /** Ob es die Einteilung gibt (nur Admin und Führung). */
  withAssignment?: boolean;
  /** Nur diese Ansichten, etwa als Reiter im Raster des Hauptfensters. */
  views?: MainView[];
}) {
  const items = ITEMS.filter(
    (item) =>
      (views
        ? views.includes(item.view)
        : item.view !== "staging" &&
          (withAssignment || item.view !== "einteilung")) &&
      !(withoutIncidents && item.view === "incidents") &&
      !(withoutMap && item.view === "map"),
  );
  return (
    <div className="main-view-bar">
      {items.map(({ view, label, Icon }) => {
        const count = view === "etb" ? newEtbEntries : 0;
        return (
          <UnstyledButton
            key={view}
            className="main-view-bar-item"
            aria-label={
              count > 0 ? `${label} ${newEntriesText(count)}` : undefined
            }
            aria-current={activeView === view ? "page" : undefined}
            onClick={() => onSelect(view)}
          >
            <span className="main-view-bar-icon">
              <Icon size={22} />
              {count > 0 && (
                <span className="main-view-bar-count">{count}</span>
              )}
            </span>
            <span>{label}</span>
          </UnstyledButton>
        );
      })}
    </div>
  );
}

const newEntriesText = (count: number) =>
  count === 1 ? "1 neuer Eintrag" : `${count} neue Einträge`;
