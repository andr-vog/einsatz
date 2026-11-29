import { Badge, Button, Group, Image, Stack, Text } from "@mantine/core";
import { IconTag } from "@tabler/icons-react";
import { useMemo } from "react";
import { berlinTimeOfDay } from "@/strength/strength";
import type { SymbolComposition } from "./composition";
import { LiveDot } from "./LiveDot";
import { PanelRow } from "./PanelRow";
import { QuickSelectToolbar } from "./QuickSelectToolbar";
import { QUICK_SELECT } from "./quick-select";
import type { PlacedSymbol } from "./SituationMap";
import type { WorkspaceSymbol } from "./SituationMapView";
import {
  SITE_PIN_COLOR,
  SITE_PIN_STATES,
  SITE_PIN_TEXT,
  sitePinDataUrl,
} from "./site-pin";
import { renderSymbolDataUrl } from "./tactical-symbol";

/**
 * Das Kartenpanel „Kartenzeichen": Schnellauswahl und „Erweitert …" zum
 * Platzieren, darunter die Liste der platzierten Kartenzeichen, jedes zum
 * Kopieren – außer den Stecknadeln selbst angelegter Einsatzstellen, die zu
 * ihrem Einsatz gehören; deren Farben erklärt eine Legende.
 */
export function SymbolsPanel({
  symbols,
  placed,
  armedQuickId,
  onArmQuick,
  onOpenAdvanced,
  onJump,
  onEdit,
  onCopy,
}: {
  symbols: WorkspaceSymbol[];
  /** Die Marker auf der Karte; die Liste zeigt dasselbe Icon und „veraltet". */
  placed: PlacedSymbol[];
  armedQuickId: string | null;
  onArmQuick: (quickId: string | null) => void;
  onOpenAdvanced: () => void;
  onJump: (lat: number, lng: number) => void;
  onEdit: (id: string) => void;
  onCopy: (composition: SymbolComposition) => void;
}) {
  const toolbarItems = useMemo(
    () =>
      QUICK_SELECT.map((i) => ({
        id: i.id,
        label: i.label,
        // Jede Schnellauswahl hat ein taktisches Zeichen.
        iconUrl: renderSymbolDataUrl(i.composition) ?? "",
      })),
    [],
  );
  const rows = useMemo(() => {
    const placedById = new Map(placed.map((p) => [p.id, p]));
    return symbols.map((s) => {
      const marker = placedById.get(s.id);
      const pin = marker?.pin ?? null;
      return {
        id: s.id,
        composition: s.composition,
        iconUrl: marker ? marker.iconUrl : renderSymbolDataUrl(s.composition),
        pin,
        name:
          (pin && marker?.label) ||
          s.composition.text?.trim() ||
          "Ohne Bezeichnung",
        labelled: Boolean(s.composition.text?.trim()),
        liveState: marker?.live ?? "none",
        stale: (marker?.opacity ?? 1) < 1,
        live: s.positionSource !== "manual",
        reportedAt: s.reportedAt,
        lat: s.lat,
        lng: s.lng,
      };
    });
  }, [placed, symbols]);

  return (
    <Stack gap="sm">
      <Group gap="xs" align="flex-start">
        <QuickSelectToolbar
          items={toolbarItems}
          armedId={armedQuickId}
          onArm={onArmQuick}
        />
        <Button size="xs" variant="light" onClick={onOpenAdvanced}>
          Erweitert …
        </Button>
      </Group>
      {rows.length === 0 ? (
        <Text c="dimmed" size="sm">
          Noch keine Kartenzeichen. Zeichen wählen und auf die Karte tippen.
        </Text>
      ) : (
        <Stack gap={4}>
          {rows.map((row) => (
            <PanelRow
              key={row.id}
              name={row.name}
              beforeName={row.labelled && <LiveDot state={row.liveState} />}
              onJump={() => onJump(row.lat, row.lng)}
              onEdit={() => onEdit(row.id)}
              onCopy={row.pin ? undefined : () => onCopy(row.composition)}
              icon={
                row.iconUrl ? (
                  <Image
                    src={row.iconUrl}
                    alt=""
                    w={22}
                    h={22}
                    // Die Stecknadel ist höher als breit.
                    fit="contain"
                  />
                ) : (
                  <IconTag
                    size={22}
                    stroke={1.5}
                    aria-label="Ohne taktisches Zeichen"
                  />
                )
              }
              meta={
                row.pin ? (
                  <Badge size="xs" color={SITE_PIN_COLOR[row.pin]}>
                    {SITE_PIN_TEXT[row.pin]}
                  </Badge>
                ) : row.stale ? (
                  <Badge size="xs" color="orange">
                    veraltet
                    {row.reportedAt && ` · ${berlinTimeOfDay(row.reportedAt)}`}
                  </Badge>
                ) : row.live ? (
                  <Badge size="xs" color="green">
                    live
                  </Badge>
                ) : null
              }
            />
          ))}
        </Stack>
      )}
      {rows.some((r) => r.pin) && <SitePinLegend />}
    </Stack>
  );
}

/** Die Farben der Stecknadeln selbst angelegter Einsatzstellen. */
function SitePinLegend() {
  return (
    <Group gap="xs" wrap="wrap">
      <Text size="xs" c="dimmed">
        Einsatzstellen:
      </Text>
      <Group
        component="ul"
        aria-label="Legende Einsatzstellen"
        gap="sm"
        wrap="wrap"
        m={0}
        p={0}
        style={{ listStyle: "none" }}
      >
        {SITE_PIN_STATES.map((state) => (
          <Group component="li" key={state} gap={4} wrap="nowrap">
            <Image src={sitePinDataUrl(state)} alt="" w={11} h={16} />
            <Text size="xs">{SITE_PIN_TEXT[state]}</Text>
          </Group>
        ))}
      </Group>
    </Group>
  );
}
