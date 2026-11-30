"use client";

import {
  Box,
  Button,
  CloseButton,
  Paper,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useClickOutside } from "@mantine/hooks";
import { type FocusEvent, useRef, useState } from "react";
import type { GeoHit } from "@/server/geocoder/geocoder";
import { addressResultKey, type ObjectResult } from "./search";
import type { What3WordsSearch } from "./useMapSearch";

export interface SearchBarProps {
  query: string;
  onQueryChange: (query: string) => void;
  objectResults: ObjectResult[];
  addressResults: GeoHit[];
  /** The typed coordinate, listed first; it needs no geocoder. */
  coordinateResult?: GeoHit | null;
  /** The What3Words address in the query, resolved on request; or none. */
  what3words?: What3WordsSearch | null;
  attribution: string;
  onChooseAddress: (hit: GeoHit) => void;
  onChooseObject: (result: ObjectResult) => void;
}

export function SearchBar({
  query,
  onQueryChange,
  objectResults,
  addressResults,
  coordinateResult = null,
  what3words = null,
  attribution,
  onChooseAddress,
  onChooseObject,
}: SearchBarProps) {
  const [listOpen, setListOpen] = useState(false);
  const boxRef = useClickOutside<HTMLDivElement>(() => setListOpen(false));
  const fieldRef = useRef<HTMLInputElement>(null);
  const open = listOpen && query.trim().length > 0;
  const nothing =
    objectResults.length === 0 &&
    addressResults.length === 0 &&
    coordinateResult === null &&
    what3words === null;

  return (
    <Box
      ref={boxRef}
      pos="relative"
      w="100%"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        fieldRef.current?.focus();
        setListOpen(false);
      }}
      onBlur={(e) => {
        if (focusLeaves(e)) setListOpen(false);
      }}
    >
      <TextInput
        ref={fieldRef}
        aria-label="Suche"
        placeholder="Objekte, Adressen, Koordinaten …"
        value={query}
        onChange={(e) => {
          setListOpen(true);
          onQueryChange(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          // Eine erkannte Koordinate braucht keine Auswahl: Enter springt hin.
          if (e.key !== "Enter" || !coordinateResult) return;
          e.preventDefault();
          setListOpen(false);
          onChooseAddress(coordinateResult);
        }}
        onFocus={() => setListOpen(true)}
        onClick={() => setListOpen(true)}
        rightSection={
          query ? (
            <CloseButton
              aria-label="Suche löschen"
              size="sm"
              onClick={() => onQueryChange("")}
            />
          ) : null
        }
      />
      {open && (
        <Paper
          withBorder
          shadow="md"
          p="xs"
          pos="absolute"
          top="100%"
          left={0}
          right={0}
          mt={4}
          style={{ zIndex: 600 }}
        >
          <Stack gap="xs">
            {coordinateResult && (
              <Stack gap={2}>
                <Text size="xs" c="dimmed" fw={600}>
                  Koordinate
                </Text>
                <Button
                  size="xs"
                  variant="subtle"
                  justify="flex-start"
                  onClick={() => {
                    setListOpen(false);
                    onChooseAddress(coordinateResult);
                  }}
                >
                  {coordinateResult.label}
                </Button>
              </Stack>
            )}
            {what3words && (
              <Stack gap={2}>
                <Text size="xs" c="dimmed" fw={600}>
                  What3Words
                </Text>
                {what3words.unavailable ? (
                  <Text size="sm" c="dimmed">
                    {what3words.unavailable}
                  </Text>
                ) : what3words.hit ? (
                  <Button
                    size="xs"
                    variant="subtle"
                    justify="flex-start"
                    onClick={() => {
                      setListOpen(false);
                      if (what3words.hit) onChooseAddress(what3words.hit);
                    }}
                  >
                    {what3words.hit.label}
                  </Button>
                ) : (
                  <Button
                    size="xs"
                    variant="light"
                    justify="flex-start"
                    loading={what3words.busy}
                    aria-label="What3Words auflösen"
                    onClick={() => void what3words.resolve()}
                  >
                    Auflösen
                  </Button>
                )}
                {what3words.hint && (
                  <Text size="sm" c="orange.8">
                    {what3words.hint}
                  </Text>
                )}
              </Stack>
            )}
            {objectResults.length > 0 && (
              <Stack gap={2}>
                <Text size="xs" c="dimmed" fw={600}>
                  Einsatzobjekte
                </Text>
                {objectResults.map((result) => (
                  <Button
                    key={result.id}
                    size="xs"
                    variant="subtle"
                    justify="flex-start"
                    onClick={() => {
                      setListOpen(false);
                      onChooseObject(result);
                    }}
                  >
                    {result.label}
                  </Button>
                ))}
              </Stack>
            )}
            {addressResults.length > 0 && (
              <Stack gap={2}>
                <Text size="xs" c="dimmed" fw={600}>
                  Adressen
                </Text>
                {addressResults.map((hit) => (
                  <Button
                    key={addressResultKey(hit)}
                    size="xs"
                    variant="subtle"
                    justify="flex-start"
                    onClick={() => {
                      setListOpen(false);
                      onChooseAddress(hit);
                    }}
                  >
                    {hit.label}
                  </Button>
                ))}
                <Text size="xs" c="dimmed">
                  {attribution}
                </Text>
              </Stack>
            )}
            {nothing && (
              <Text size="sm" c="dimmed">
                Keine Treffer.
              </Text>
            )}
          </Stack>
        </Paper>
      )}
    </Box>
  );
}

/** Focus moved to an element outside field and list, e.g. by Tab. A click on
 * something unfocusable has no target here and is left to `useClickOutside`. */
function focusLeaves(e: FocusEvent<HTMLElement>): boolean {
  const next = e.relatedTarget;
  return next instanceof Node && !e.currentTarget.contains(next);
}
