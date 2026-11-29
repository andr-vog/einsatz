"use client";

import { Box, Button, Group, Stack, Text, Title } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import type { MapAdapter, MapAdapterFactory } from "@/map/adapter";
import { FALLBACK_VIEW, type MapView } from "@/map/view";

export interface DefaultViewPanelProps {
  /** Der Standardausschnitt der Organisation; `null`, solange keiner gesetzt ist. */
  defaultView: MapView | null;
  tileUrl: string;
  attribution: string;
  onSave: (view: MapView) => Promise<ActionResult>;
  /** Für Tests injizierbar. */
  factory?: MapAdapterFactory;
}

const describeView = (view: MapView) =>
  `${view.lat.toFixed(5)}, ${view.lng.toFixed(5)}, Zoom ${view.zoom}`;

/**
 * Der Standardausschnitt der Organisation: Karte zeigen, Ausschnitt wählen,
 * „Aktuellen Ausschnitt übernehmen“. Neue Rahmeneinsätze übernehmen ihn.
 */
export function DefaultViewPanel({
  defaultView,
  tileUrl,
  attribution,
  onSave,
  factory,
}: DefaultViewPanelProps) {
  const [saved, setSaved] = useState(defaultView);
  const saving = useActionRunner();
  const containerRef = useRef<HTMLDivElement>(null);
  const adapterRef = useRef<MapAdapter | null>(null);
  // Nur beim ersten Aufbau gelesen: ein Refresh baut die Karte nicht neu.
  const initialRef = useRef({ view: defaultView, tileUrl, attribution });

  useEffect(() => {
    let disposed = false;
    const start = async () => {
      const resolved =
        factory ??
        (await import("@/map/leaflet-adapter")).leafletMapAdapterFactory;
      if (disposed || !containerRef.current) return;
      const { view, tileUrl, attribution } = initialRef.current;
      adapterRef.current = resolved.create(containerRef.current, {
        initialView: view ?? FALLBACK_VIEW,
        tileUrl,
        attribution,
      });
    };
    void start();
    return () => {
      disposed = true;
      adapterRef.current?.destroy();
      adapterRef.current = null;
    };
  }, [factory]);

  const takeOver = () => {
    const view = adapterRef.current?.getView();
    if (!view) return;
    void saving.run(async () => {
      const result = await onSave(view);
      if (!result.error) setSaved(view);
      return result;
    });
  };

  return (
    <Stack>
      <Title order={3}>Standardausschnitt</Title>
      <Text size="sm" c="dimmed">
        Neue Rahmeneinsätze übernehmen ihn als ihren Standardausschnitt; die
        Adresssuche bevorzugt ohne Kartenmitte Treffer in seiner Nähe.
      </Text>
      <Box
        ref={containerRef}
        h={360}
        style={{ borderRadius: "var(--mantine-radius-sm)" }}
        aria-label="Karte für den Standardausschnitt"
        role="region"
      />
      <Group justify="space-between">
        <Text size="sm">
          {saved
            ? `Aktuell: ${describeView(saved)}`
            : "Nicht gesetzt – es gilt der Raum Steinheim an der Murr/Großbottwar."}
        </Text>
        <Button loading={saving.busy} onClick={takeOver}>
          Aktuellen Ausschnitt übernehmen
        </Button>
      </Group>
      <ErrorAlert error={saving.error} onClose={() => saving.setError(null)} />
    </Stack>
  );
}
