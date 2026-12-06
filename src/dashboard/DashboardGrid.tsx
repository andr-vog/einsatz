"use client";

import { ActionIcon, Group, Text } from "@mantine/core";
import {
  IconArrowsDiagonal2,
  IconGripVertical,
  IconSettings,
  IconTrash,
} from "@tabler/icons-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";
import {
  bottomOf,
  GRID_COLUMNS,
  moveWidget,
  readingOrder,
  resizeWidget,
  WIDGET_INFO,
  type Widget,
} from "./layout";

/** Zeilenhöhe und Abstand des Rasters in CSS-Pixeln (bei 100 % Zoom). */
export const ROW_HEIGHT = 80;
export const GAP = 8;

interface Drag {
  id: string;
  mode: "move" | "resize";
  startX: number;
  startY: number;
  origin: Widget[];
  colStep: number;
  rowStep: number;
}

export interface DashboardGridProps {
  widgets: Widget[];
  /** Im Bearbeiten-Modus: ziehen, Größe ändern, einstellen, entfernen. */
  editing: boolean;
  onChange?: (widgets: Widget[]) => void;
  onEditSettings?: (id: string) => void;
  onRemove?: (id: string) => void;
  renderContent: (widget: Widget) => ReactNode;
}

/**
 * Das Raster eines Dashboards (Spezifikation 23): 12 Spalten, feste
 * Zeilenhöhe, Bausteine auf ganzen Zellen. Am Handy stehen sie in
 * Lesereihenfolge untereinander (CSS). Bearbeiten mit der Maus (Kopfleiste
 * ziehen, Ecke ziehen) oder der Tastatur (Pfeiltasten am Griff verschieben,
 * mit Umschalt die Größe ändern).
 */
export function DashboardGrid({
  widgets,
  editing,
  onChange,
  onEditSettings,
  onRemove,
  renderContent,
}: DashboardGridProps) {
  const grid = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<Widget[] | null>(null);
  const shown = preview ?? widgets;
  const rows = bottomOf(shown) + (editing ? 3 : 0);

  const startDrag = (
    event: PointerEvent<HTMLElement>,
    id: string,
    mode: Drag["mode"],
  ) => {
    if (!editing || event.button !== 0) return;
    const element = grid.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    // Bei Zoom misst das Rechteck in Bildschirmpixeln, clientWidth nicht.
    const scale =
      element.clientWidth > 0 ? rect.width / element.clientWidth : 1;
    const colStep = (rect.width + GAP * scale) / GRID_COLUMNS;
    const rowStep = (ROW_HEIGHT + GAP) * (scale || 1);
    if (!(colStep > 0) || !(rowStep > 0)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = {
      id,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      origin: widgets,
      colStep,
      rowStep,
    };
  };

  const dragTo = (event: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const widget = d.origin.find((w) => w.id === d.id);
    if (!widget) return;
    const dx = Math.round((event.clientX - d.startX) / d.colStep);
    const dy = Math.round((event.clientY - d.startY) / d.rowStep);
    setPreview(
      d.mode === "move"
        ? moveWidget(d.origin, d.id, widget.x + dx, widget.y + dy)
        : resizeWidget(d.origin, d.id, widget.w + dx, widget.h + dy),
    );
  };

  const endDrag = () => {
    if (!drag.current) return;
    drag.current = null;
    if (preview) onChange?.(preview);
    setPreview(null);
  };

  const onKey = (event: KeyboardEvent<HTMLElement>, widget: Widget) => {
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const delta = step[event.key];
    if (!delta) return;
    event.preventDefault();
    const [dx, dy] = delta;
    onChange?.(
      event.shiftKey
        ? resizeWidget(widgets, widget.id, widget.w + dx, widget.h + dy)
        : moveWidget(widgets, widget.id, widget.x + dx, widget.y + dy),
    );
  };

  return (
    <div
      ref={grid}
      className={`dashboard-grid${editing ? " dashboard-grid--editing" : ""}`}
      style={
        {
          "--rows": rows,
          "--row-height": `${ROW_HEIGHT}px`,
          "--gap": `${GAP}px`,
        } as CSSProperties
      }
    >
      {readingOrder(shown).map((widget) => {
        const label = WIDGET_INFO[widget.kind].label;
        return (
          <section
            key={widget.id}
            className={`dashboard-widget dashboard-widget--${widget.kind}${drag.current?.id === widget.id ? " dashboard-widget--dragging" : ""}`}
            aria-label={label}
            data-widget={widget.id}
            style={
              {
                "--x": widget.x + 1,
                "--y": widget.y + 1,
                "--w": widget.w,
                "--h": widget.h,
              } as CSSProperties
            }
          >
            <Group
              gap={4}
              wrap="nowrap"
              className="dashboard-widget__head"
              onPointerDown={(e) => startDrag(e, widget.id, "move")}
              onPointerMove={dragTo}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              {editing && (
                <ActionIcon
                  variant="subtle"
                  size="sm"
                  aria-label={`${label} verschieben (Pfeiltasten, mit Umschalt Größe)`}
                  onKeyDown={(e) => onKey(e, widget)}
                  className="dashboard-widget__grip"
                >
                  <IconGripVertical size={16} />
                </ActionIcon>
              )}
              <Text size="xs" fw={700} tt="uppercase" c="dimmed" truncate>
                {label}
              </Text>
              {editing && (
                <Group gap={2} ml="auto" wrap="nowrap">
                  <ActionIcon
                    variant="subtle"
                    size="sm"
                    aria-label={`${label} einstellen`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => onEditSettings?.(widget.id)}
                  >
                    <IconSettings size={16} />
                  </ActionIcon>
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    size="sm"
                    aria-label={`${label} entfernen`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => onRemove?.(widget.id)}
                  >
                    <IconTrash size={16} />
                  </ActionIcon>
                </Group>
              )}
            </Group>
            <div className="dashboard-widget__body">
              {renderContent(widget)}
            </div>
            {editing && (
              <span
                className="dashboard-widget__resize"
                role="presentation"
                title="Größe ändern"
                onPointerDown={(e) => startDrag(e, widget.id, "resize")}
                onPointerMove={dragTo}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                <IconArrowsDiagonal2 size={14} />
              </span>
            )}
          </section>
        );
      })}
    </div>
  );
}
