"use client";

import { UnstyledButton } from "@mantine/core";
import {
  IconAlertTriangle,
  IconAmbulance,
  IconMap,
  IconNotebook,
  IconUsersGroup,
} from "@tabler/icons-react";
import "./main-view-bar.css";

export type MainView = "map" | "etb" | "strength" | "vehicles" | "incidents";

const ITEMS: { view: MainView; label: string; Icon: typeof IconMap }[] = [
  { view: "map", label: "Lagekarte", Icon: IconMap },
  { view: "etb", label: "ETB", Icon: IconNotebook },
  { view: "strength", label: "Stärke", Icon: IconUsersGroup },
  { view: "vehicles", label: "Fahrzeuge", Icon: IconAmbulance },
  { view: "incidents", label: "Einsätze", Icon: IconAlertTriangle },
];

export function MainViewBar({
  activeView,
  onSelect,
  newEtbEntries,
  withoutIncidents = false,
}: {
  activeView: MainView;
  onSelect: (view: MainView) => void;
  newEtbEntries: number;
  /** Im Einzeleinsatz gibt es den Hauptbereich „Einsätze“ nicht. */
  withoutIncidents?: boolean;
}) {
  const items = withoutIncidents
    ? ITEMS.filter((item) => item.view !== "incidents")
    : ITEMS;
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
