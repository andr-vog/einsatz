"use client";

import {
  Alert,
  Button,
  Card,
  Group,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { ExerciseBadge } from "@/frame-operations/ExerciseBadge";
import { FrameOperationStatusBadge } from "@/frame-operations/FrameOperationStatusBadge";
import type { FrameOperationStatus } from "@/server/frame-operations/frame-operations";

/** Ein Rahmeneinsatz, wie die Seite „Übungen“ ihn zeigt. */
export interface ExerciseRow {
  id: string;
  number: string;
  name: string;
  status: FrameOperationStatus;
  notConducted: boolean;
  exercise: boolean;
}

/**
 * Übungen in der Datenversorgung: löschen und, für Rahmeneinsätze von vor
 * den Übungen, nachträglich als Übung kennzeichnen. Beides nur mit zweitem
 * Faktor.
 */
export function ExercisesPanel({
  exercises,
  candidates,
  mayEdit,
  onDelete,
  onMark,
}: {
  exercises: ExerciseRow[];
  candidates: ExerciseRow[];
  /** Ob die Sitzung mit zweitem Faktor entstand. */
  mayEdit: boolean;
  onDelete: (id: string, confirmedNumber: string) => Promise<ActionResult>;
  onMark: (id: string) => Promise<ActionResult>;
}) {
  const [deleting, setDeleting] = useState<ExerciseRow | null>(null);
  const [marking, setMarking] = useState<ExerciseRow | null>(null);
  const [typed, setTyped] = useState("");

  return (
    <Stack>
      {!mayEdit && (
        <Alert color="yellow">
          Übungen kennzeichnen und löschen nur nach Anmeldung mit zweitem
          Faktor. Bitte ab- und neu anmelden.
        </Alert>
      )}
      <Text size="sm" c="dimmed">
        Übungen zählen mit eigener Nummer (T-…) und sind überall gekennzeichnet.
        Gelöscht wird eine Übung vollständig: ETB, Karte, Fahrzeuge, Protokolle
        und Patientenprotokolle samt Schlüssel. Echte Einsätze lassen sich nicht
        löschen. Jede Löschung steht im Systemprotokoll.
      </Text>

      <Title order={3} size="h4">
        Übungen
      </Title>
      {exercises.length === 0 && <Text c="dimmed">Keine Übungen.</Text>}
      {exercises.map((row) => (
        <Row key={row.id} row={row}>
          <Button
            color="red"
            variant="light"
            size="xs"
            disabled={!mayEdit}
            onClick={() => {
              setTyped("");
              setDeleting(row);
            }}
          >
            Löschen
          </Button>
        </Row>
      ))}

      {candidates.length > 0 && (
        <>
          <Title order={3} size="h4">
            Nachträglich als Übung kennzeichnen
          </Title>
          <Text size="sm" c="dimmed">
            Nur Rahmeneinsätze, die es vor den Übungen schon gab und die kein
            Patientenprotokoll haben. Sie bekommen eine Nummer der Übungsreihe;
            ihre bisherige Nummer wird frei, wenn sie die letzte des Jahres war.
          </Text>
          {candidates.map((row) => (
            <Row key={row.id} row={row}>
              <Button
                variant="default"
                size="xs"
                disabled={!mayEdit}
                onClick={() => setMarking(row)}
              >
                Als Übung kennzeichnen
              </Button>
            </Row>
          ))}
        </>
      )}

      <ConfirmationModal
        opened={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Übung löschen"
        confirmLabel="Endgültig löschen"
        onConfirm={() =>
          deleting ? onDelete(deleting.id, typed) : Promise.resolve({})
        }
      >
        <Text>
          {deleting?.number} „{deleting?.name}“ wird mit allem gelöscht, was
          dazu gehört. Das lässt sich nicht rückgängig machen.
        </Text>
        <TextInput
          label={`Zur Bestätigung die Nummer ${deleting?.number ?? ""} eingeben`}
          value={typed}
          onChange={(event) => setTyped(event.currentTarget.value)}
          autoComplete="off"
        />
      </ConfirmationModal>

      <ConfirmationModal
        opened={marking !== null}
        onClose={() => setMarking(null)}
        title="Als Übung kennzeichnen"
        confirmLabel="Als Übung kennzeichnen"
        confirmColor="blue"
        onConfirm={() => (marking ? onMark(marking.id) : Promise.resolve({}))}
      >
        <Text>
          {marking?.number} „{marking?.name}“ wird eine Übung. Das lässt sich
          nicht rückgängig machen; danach lässt er sich löschen.
        </Text>
      </ConfirmationModal>
    </Stack>
  );
}

function Row({
  row,
  children,
}: {
  row: ExerciseRow;
  children: React.ReactNode;
}) {
  return (
    <Card withBorder padding="sm" aria-label={`${row.number} ${row.name}`}>
      <Group justify="space-between" wrap="nowrap">
        <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
          <Text c="dimmed" fw={600} style={{ flexShrink: 0 }}>
            {row.number}
          </Text>
          <Text fw={600} style={{ overflowWrap: "anywhere" }}>
            {row.name}
          </Text>
        </Group>
        <Group gap="xs" wrap="nowrap" style={{ flexShrink: 0 }}>
          <ExerciseBadge exercise={row.exercise} />
          <FrameOperationStatusBadge
            status={row.status}
            notConducted={row.notConducted}
          />
          {children}
        </Group>
      </Group>
    </Card>
  );
}
