"use client";

import {
  Autocomplete,
  Chip,
  CloseButton,
  NativeSelect,
  TextInput,
} from "@mantine/core";
import {
  type KeyboardEvent,
  type KeyboardEventHandler,
  type ReactNode,
  useState,
} from "react";
import {
  correspondentKey,
  type LastUsed,
  orderCorrespondents,
  sameCorrespondent,
} from "./entry-route";
import "./entry-route-fields.css";

const CHANNELS = ["Funk", "Telefon", "Persönlich"];
/** Der Weg, mit dem ein neuer Eintrag beginnt. */
export const DEFAULT_CHANNEL = CHANNELS[0];
/** Der Wert der Option „ohne"; ein Eintrag ohne Weg hat `null`. */
const NO_CHANNEL = "";
/** Der Wert der Option „Andere …", die aus der Auswahl ein Textfeld macht. */
const OTHER_CHANNEL = "andere";

/**
 * Der Weg eines Eintrags als Auswahl ohne sichtbares Label. „Andere …" macht
 * daraus ein Textfeld; „×" macht wieder die Auswahl daraus, mit dem Weg von
 * vorher. Ein Weg, den die Auswahl nicht bietet, steht im Textfeld, auch
 * wenn er erst später kommt; „×" führt dann zu Funk.
 */
export function EntryChannelSelect({
  size = "sm",
  value,
  onChange,
  onKeyDown,
}: {
  size?: "xs" | "sm";
  value: string | null;
  onChange: (channel: string | null) => void;
  onKeyDown?: KeyboardEventHandler<HTMLElement>;
}) {
  const offered = value === null || CHANNELS.includes(value);
  const [otherOpen, setOtherOpen] = useState(!offered);
  const [otherChosen, setOtherChosen] = useState(false);
  const [backFromOther, setBackFromOther] = useState(false);
  const [channelBeforeOther, setChannelBeforeOther] = useState(
    offered ? value : DEFAULT_CHANNEL,
  );

  const openOther = () => {
    setChannelBeforeOther(value);
    setOtherOpen(true);
    setOtherChosen(true);
    onChange(null);
  };

  const closeOther = () => {
    setOtherOpen(false);
    setBackFromOther(true);
    onChange(channelBeforeOther);
  };

  // Ein Weg, den die Auswahl nicht bietet, kann auch nach dem Mounten kommen
  // (der gemerkte Weg); das Textfeld bleibt dann auch, wenn es geleert wird.
  if (!offered && !otherOpen) setOtherOpen(true);

  if (otherOpen) {
    return (
      // Das „×" steht im Feld, damit es bei 360 px neben dem Knopf „Eintrag
      // hinzufügen" noch 150 px breit ist.
      <TextInput
        className="entry-channel-other"
        size={size}
        aria-label="Weg"
        // Nur nach „Andere …", nicht beim Öffnen einer Korrektur.
        autoFocus={otherChosen}
        value={value ?? ""}
        onChange={(e) => onChange(e.currentTarget.value || null)}
        onKeyDown={onKeyDown}
        rightSectionPointerEvents="all"
        rightSection={
          <CloseButton
            size={size}
            aria-label="Zurück zur Auswahl"
            onClick={closeOther}
          />
        }
      />
    );
  }

  return (
    <NativeSelect
      size={size}
      aria-label="Weg"
      // Nach „×" steht der Fokus wieder auf der Auswahl, die das Textfeld ersetzt.
      autoFocus={backFromOther}
      data={[
        ...CHANNELS,
        { value: OTHER_CHANNEL, label: "Andere …" },
        { value: NO_CHANNEL, label: "ohne" },
      ]}
      value={value ?? NO_CHANNEL}
      onChange={(e) => {
        const chosen = e.currentTarget.value;
        if (chosen === OTHER_CHANNEL) openOther();
        else onChange(chosen || null);
      }}
      onKeyDown={onKeyDown}
    />
  );
}

/** So viele zuletzt benutzte Werte stehen als Chips neben dem Feld. */
const RECENT_CHIPS = 3;

/**
 * Von oder An als Feld mit Vorschlägen beim Tippen (Funkrufnamen, Stellen,
 * bisher benutzte Namen), daneben die drei auf diesem Gerät zuletzt benutzten
 * als Chips. Ein Tipp auf einen Chip setzt ihn ins Feld, ein erneuter leert es.
 */
export function EntryRouteField({
  label,
  value,
  onChange,
  options,
  lastUsed,
  onSubmit,
  action,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  options: string[];
  /** Wann die Werte zuletzt benutzt wurden; die jüngsten stehen als Chips da. */
  lastUsed: LastUsed;
  /** Strg/⌘+Enter im Feld: schickt den Eintrag mit diesem Wert ab. */
  onSubmit?: (value: string | null) => void;
  /** Steht am Ende der Zeile, etwa „Von und An tauschen“. */
  action?: ReactNode;
}) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  return (
    <fieldset className="entry-route-chips" aria-label={label}>
      <span className="entry-route-chips-label" aria-hidden>
        {label}
      </span>
      <Autocomplete
        className="entry-route-field"
        aria-label={label}
        size="xs"
        placeholder="Funkrufname, Stelle …"
        // Vorschläge erst beim Tippen, auch nicht beim Klick ins leere Feld.
        dropdownOpened={dropdownOpen && Boolean(value)}
        onDropdownOpen={() => setDropdownOpen(true)}
        onDropdownClose={() => setDropdownOpen(false)}
        limit={8}
        data={options}
        value={value ?? ""}
        onChange={(typed) => onChange(typed || null)}
        onKeyDown={(e) => {
          if (!isSubmitShortcut(e)) return;
          e.preventDefault();
          onSubmit?.(markedSuggestion(e.currentTarget) ?? value);
        }}
      />
      <div className="entry-route-chips-row">
        {recentlyUsed(options, lastUsed).map((option) => (
          <Chip
            key={option}
            size="sm"
            variant="light"
            checked={sameCorrespondent(option, value)}
            onChange={() =>
              onChange(sameCorrespondent(option, value) ? null : option)
            }
          >
            {option}
          </Chip>
        ))}
      </div>
      {action}
    </fieldset>
  );
}

/** Die zuletzt benutzten Werte, die es noch gibt, die jüngsten zuerst. */
function recentlyUsed(options: string[], lastUsed: LastUsed): string[] {
  return orderCorrespondents(
    options.filter((option) =>
      Object.hasOwn(lastUsed, correspondentKey(option)),
    ),
    lastUsed,
  ).slice(0, RECENT_CHIPS);
}

/** Strg/⌘+Enter schickt den Eintrag ab, aus jedem seiner Eingabefelder. */
export const isSubmitShortcut = (e: KeyboardEvent) =>
  e.key === "Enter" && (e.ctrlKey || e.metaKey);

/**
 * Der mit den Pfeiltasten markierte Vorschlag. Die Autocomplete übernimmt ihn
 * erst nach dem eigenen Tastendruck-Handler, abgeschickt wird aber er.
 */
const markedSuggestion = (field: HTMLInputElement) => {
  const id = field.getAttribute("aria-activedescendant");
  return id ? document.getElementById(id)?.textContent || null : null;
};
