"use client";

import { Paper, Stack, Text, Title } from "@mantine/core";
import type { ActionResult } from "@/app/action-result";
import {
  type ArrivalValues,
  type KnownVehicle,
  RoomSummary,
  StagingRoom,
  type StagingRoomProps,
  type StayView,
} from "./StagingRoomView";

export interface StagingPanelProps {
  rooms: { id: string; name: string }[];
  /** Die Aufenthalte aller Räume, je mit ihrem Raum. */
  stays: (StayView & { stationId: string })[];
  readOnly: boolean;
  incidents: StagingRoomProps["incidents"];
  vehicleTypes: string[];
  knownVehicles: KnownVehicle[];
  organizationalUnitNames: string[];
  onAccept: (roomId: string, arrival: ArrivalValues) => Promise<ActionResult>;
  onDepart: StagingRoomProps["onDepart"];
}

/**
 * Der Reiter „Bereitstellung“ im Hauptfenster (Spezifikation 18/19): je
 * Bereitstellungsraum die Fahrzeuge darin, Annehmen auf Knopfdruck und
 * Abgang wie in der Raumansicht.
 */
export function StagingPanel(props: StagingPanelProps) {
  if (props.rooms.length === 0) {
    return (
      <Text c="dimmed" size="sm">
        Kein Bereitstellungsraum. Anlegen unter „Stärke“ mit „+ Stelle“ und der
        Art „Bereitstellungsraum“.
      </Text>
    );
  }
  return (
    <Stack gap="lg">
      {props.rooms.map((room) => (
        <Paper
          key={room.id}
          withBorder
          p="sm"
          component="section"
          aria-label={room.name}
        >
          <Stack gap="sm">
            <Stack gap={0}>
              <Title order={3} size="h4">
                {room.name}
              </Title>
              <RoomSummary
                stays={props.stays.filter((s) => s.stationId === room.id)}
              />
            </Stack>
            <StagingRoom
              room={room}
              readOnly={props.readOnly}
              stays={props.stays.filter((s) => s.stationId === room.id)}
              incidents={props.incidents}
              otherRooms={props.rooms.filter((r) => r.id !== room.id)}
              vehicleTypes={props.vehicleTypes}
              knownVehicles={props.knownVehicles}
              organizationalUnitNames={props.organizationalUnitNames}
              onAccept={(arrival) => props.onAccept(room.id, arrival)}
              onDepart={props.onDepart}
              arrivalFolded
            />
          </Stack>
        </Paper>
      ))}
    </Stack>
  );
}
