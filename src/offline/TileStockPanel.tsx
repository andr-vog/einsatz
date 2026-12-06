"use client";

import {
  Alert,
  Button,
  Checkbox,
  Group,
  Progress,
  Stack,
  Text,
} from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { type MapStyleId, mapStyles } from "@/map/tiles";
import type { ViewExtent } from "@/map/view";
import {
  boundsOf,
  clearTileStock,
  STOCK_MAX_TILES,
  STOCK_MAX_ZOOM,
  STOCK_MIN_ZOOM,
  type StockResult,
  stockedTileCount,
  stockTileUrls,
  storeTiles,
} from "./tile-stock";

const number = (n: number) => n.toLocaleString("de-DE");

type State =
  | { step: "idle" }
  | { step: "ask"; urls: string[] }
  | { step: "loading"; done: number; total: number }
  | { step: "done"; result: StockResult }
  | { step: "error"; message: string };

/**
 * „Offline-Karte“ im Ebenen-Panel: lädt die Kacheln des sichtbaren
 * Ausschnitts für die gewählten Kartenstile in den Vorrat des Geräts. Nennt
 * vorher, wie viele es sind, und lädt höchstens die Tagesgrenze des Proxys.
 */
export function TileStockPanel({
  getViewExtent,
}: {
  getViewExtent: () => ViewExtent | null;
}) {
  const [styles, setStyles] = useState<MapStyleId[]>(["karte"]);
  const [state, setState] = useState<State>({ step: "idle" });
  const [stocked, setStocked] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const supported = typeof caches !== "undefined";

  useEffect(() => {
    if (!supported || state.step === "loading") return;
    void stockedTileCount().then(setStocked, () => setStocked(null));
  }, [supported, state.step]);
  useEffect(() => () => abort.current?.abort(), []);

  if (!supported) return null;

  const prepare = () => {
    const view = getViewExtent();
    if (!view) return;
    const urls = stockTileUrls(boundsOf(view), styles);
    if (urls.length > STOCK_MAX_TILES) {
      setState({
        step: "error",
        message: `Der Ausschnitt braucht ${number(urls.length)} Kacheln, mehr als ${number(STOCK_MAX_TILES)} am Tag. Bitte näher heranzoomen oder weniger Kartenstile wählen.`,
      });
      return;
    }
    setState({ step: "ask", urls });
  };

  const load = async (urls: string[]) => {
    const controller = new AbortController();
    abort.current = controller;
    setState({ step: "loading", done: 0, total: urls.length });
    const result = await storeTiles(urls, {
      signal: controller.signal,
      onProgress: ({ done, total }) =>
        setState({ step: "loading", done, total }),
    });
    abort.current = null;
    setState({ step: "done", result });
  };

  return (
    <Stack component="section" aria-labelledby="tile-stock-heading" gap="xs">
      <Text id="tile-stock-heading" fw={600} size="sm">
        Offline-Karte
      </Text>
      <Text size="xs" c="dimmed">
        Speichert die Karte des sichtbaren Ausschnitts (Zoom {STOCK_MIN_ZOOM}{" "}
        bis {STOCK_MAX_ZOOM}) auf diesem Gerät. Ohne Netz zeigt die Lagekarte
        dann diese Kacheln.
      </Text>
      <Checkbox.Group
        value={styles}
        onChange={(value) => {
          setStyles(value as MapStyleId[]);
          setState({ step: "idle" });
        }}
        aria-label="Kartenstile für die Offline-Karte"
      >
        <Group gap="sm">
          {mapStyles().map((style) => (
            <Checkbox
              key={style.id}
              value={style.id}
              label={style.label}
              size="xs"
            />
          ))}
        </Group>
      </Checkbox.Group>

      {state.step === "ask" ? (
        <Alert color="blue" p="xs">
          <Text size="sm">
            {number(state.urls.length)} Kacheln laden? Das Luftbild ist langsam;
            das Laden läuft weiter, solange die Lageansicht offen ist.
          </Text>
          <Group gap="xs" mt="xs">
            <Button size="compact-sm" onClick={() => void load(state.urls)}>
              Laden
            </Button>
            <Button
              size="compact-sm"
              variant="subtle"
              onClick={() => setState({ step: "idle" })}
            >
              Abbrechen
            </Button>
          </Group>
        </Alert>
      ) : state.step === "loading" ? (
        <Stack gap={4}>
          <Progress
            value={(state.done / Math.max(state.total, 1)) * 100}
            aria-label="Fortschritt der Offline-Karte"
          />
          <Group justify="space-between">
            <Text size="xs">
              {number(state.done)} von {number(state.total)} Kacheln
            </Text>
            <Button
              size="compact-xs"
              variant="subtle"
              onClick={() => abort.current?.abort()}
            >
              Abbrechen
            </Button>
          </Group>
        </Stack>
      ) : (
        <Button
          size="xs"
          variant="default"
          disabled={styles.length === 0}
          onClick={prepare}
        >
          Ausschnitt offline speichern
        </Button>
      )}

      {state.step === "error" && (
        <Text size="sm" c="red.8">
          {state.message}
        </Text>
      )}
      {state.step === "done" && (
        <Text size="sm">{resultText(state.result)}</Text>
      )}

      {stocked !== null && stocked > 0 && state.step !== "loading" && (
        <Group justify="space-between">
          <Text size="xs" c="dimmed">
            Auf diesem Gerät: {number(stocked)} Kacheln
          </Text>
          <Button
            size="compact-xs"
            variant="subtle"
            color="red"
            onClick={() =>
              void clearTileStock().then(() => {
                setStocked(0);
                setState({ step: "idle" });
              })
            }
          >
            Löschen
          </Button>
        </Group>
      )}
    </Stack>
  );
}

function resultText(result: StockResult): string {
  switch (result.outcome) {
    case "fertig":
      return result.failed > 0
        ? `Fertig: ${number(result.stored)} Kacheln neu gespeichert, ${number(result.failed)} lieferte der Dienst nicht.`
        : `Fertig: ${number(result.stored)} Kacheln neu gespeichert.`;
    case "abgebrochen":
      return `Abgebrochen nach ${number(result.stored)} neuen Kacheln.`;
    case "tagesgrenze":
      return `Tagesgrenze für neue Kacheln erreicht, ${number(result.stored)} gespeichert. Morgen geht es weiter.`;
  }
}
