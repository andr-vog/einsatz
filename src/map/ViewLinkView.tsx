"use client";

import { Paper } from "@mantine/core";
import { ColorSchemeControl } from "@/app/ColorSchemeControl";
import {
  ReadOnlySituationMap,
  type ReadOnlySituationMapData,
  type ReadOnlySituationMapSeams,
} from "./ReadOnlySituationMap";
import { useMapFocus } from "./useMapFocus";

export type ViewLinkViewProps = ReadOnlySituationMapData &
  ReadOnlySituationMapSeams;

/**
 * Die Lagekarte hinter einem Ansichtslink: nur lesen, keine Ortung. Über dem
 * Standard-Ausschnitt-Knopf der Umschalter für die Darstellung (Spezifikation
 * 25); einen Footer gibt es auf der Vollbildkarte nicht.
 */
export function ViewLinkView(props: ViewLinkViewProps) {
  const focus = useMapFocus(props.frameOperationDefaultView);
  return (
    <ReadOnlySituationMap
      {...props}
      basePath="/view"
      focus={focus}
      // Tap auf ein Zeichen zentriert die Karte, keine Navigation.
      onSelect={(target) => focus.jumpTo(target.lat, target.lng)}
      homeButtonBottom={104}
    >
      <Paper
        pos="absolute"
        bottom={160}
        right={18}
        radius="xl"
        shadow="md"
        style={{ zIndex: 500 }}
      >
        <ColorSchemeControl size="lg" />
      </Paper>
    </ReadOnlySituationMap>
  );
}
