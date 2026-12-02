"use client";

import { type DragEvent, useState } from "react";

/**
 * Ein Fahrzeug zum Ziehen und Ablegen in der Disposition (Spezifikation 18):
 * die eigene Art im `DataTransfer`, damit sich weder Text noch Dateien
 * ablegen lassen.
 */
export const VEHICLE_DRAG_TYPE = "application/x-einsatz-fahrzeug";

/** Macht ein Element zur Quelle für das Fahrzeug `vehicleId`. */
export function vehicleDragProps(vehicleId: string, enabled: boolean) {
  if (!enabled) return {};
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData(VEHICLE_DRAG_TYPE, vehicleId);
      event.dataTransfer.effectAllowed = "move";
    },
  };
}

const carriesVehicle = (event: DragEvent) =>
  Array.from(event.dataTransfer?.types ?? []).includes(VEHICLE_DRAG_TYPE);

/**
 * Macht ein Element zum Ziel für ein Fahrzeug; `over`, solange eins darüber
 * gehalten wird. Ohne `onDrop` nimmt es nichts an.
 */
export function useVehicleDrop(onDrop: ((vehicleId: string) => void) | null) {
  const [over, setOver] = useState(false);
  if (!onDrop) return { over: false, props: {} };
  return {
    over,
    props: {
      onDragEnter: (event: DragEvent) => {
        if (carriesVehicle(event)) setOver(true);
      },
      onDragOver: (event: DragEvent) => {
        if (!carriesVehicle(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      },
      onDragLeave: (event: DragEvent) => {
        const to = event.relatedTarget;
        if (!(to instanceof Node && event.currentTarget.contains(to))) {
          setOver(false);
        }
      },
      onDrop: (event: DragEvent) => {
        setOver(false);
        const vehicleId = event.dataTransfer.getData(VEHICLE_DRAG_TYPE);
        if (!vehicleId) return;
        event.preventDefault();
        onDrop(vehicleId);
      },
    },
  };
}
