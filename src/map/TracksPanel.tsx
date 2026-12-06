"use client";

import { Anchor, Box, Group, Stack, Switch, Text } from "@mantine/core";
import { formatDistance, type Track, trackLength } from "@/tracks/track";

/** Eine Fahrzeugspur, wie die Karte sie zeigt: mit ihrer Farbe. */
export type ColoredTrack = Track & { color: string };

export interface TracksPanelProps {
  shown: boolean;
  onToggle: (shown: boolean) => void;
  /** Die gezeigten Spuren; leer, solange ausgeschaltet. */
  tracks: ColoredTrack[];
  /** Der GPX-Download; ohne (nur Führung und Admin) kein Link. */
  gpxUrl: string | null;
}

/**
 * „Fahrzeugspuren“ im Ebenen-Panel: der Schalter, und eingeschaltet je Spur
 * Farbe, Name und Strecke, dazu der GPX-Download.
 */
export function TracksPanel({
  shown,
  onToggle,
  tracks,
  gpxUrl,
}: TracksPanelProps) {
  return (
    <Stack component="section" aria-labelledby="tracks-heading" gap="xs">
      <Text id="tracks-heading" fw={600} size="sm">
        Fahrzeugspuren
      </Text>
      <Switch
        label="Spuren auf der Karte zeigen"
        checked={shown}
        onChange={(e) => onToggle(e.currentTarget.checked)}
      />
      {shown && tracks.length === 0 && (
        <Text size="sm" c="dimmed">
          Noch keine Spuren: Sie entstehen, sobald ein Kartenzeichen einem
          Traccar-Gerät folgt.
        </Text>
      )}
      {shown &&
        tracks.map((track) => (
          <Group key={track.mapSymbolId} gap="xs" wrap="nowrap">
            <Box
              aria-hidden="true"
              w={16}
              h={4}
              style={{ background: track.color, flex: "none" }}
            />
            <Text size="sm" style={{ overflowWrap: "anywhere" }}>
              {track.label}
            </Text>
            <Text size="sm" c="dimmed" style={{ marginLeft: "auto" }}>
              {formatDistance(trackLength(track.points))}
            </Text>
          </Group>
        ))}
      {gpxUrl && (
        <Anchor href={gpxUrl} size="sm" download>
          Alle Spuren als GPX herunterladen
        </Anchor>
      )}
    </Stack>
  );
}
