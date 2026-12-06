"use client";

import {
  Alert,
  Badge,
  Button,
  Code,
  Group,
  List,
  Paper,
  ScrollArea,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import type { RunState, UpdateState } from "@/server/update/app-update";

export interface UpdatePanelProps {
  initialState: UpdateState;
  /** Nur eine Sitzung mit zweitem Faktor darf ein Update beauftragen. */
  mayUpdate: boolean;
  onCheck: () => Promise<ActionResult>;
  onUpdate: (commit: string) => Promise<ActionResult>;
}

/** Wie oft die Seite nachfragt, solange der Dienst arbeitet. */
export const POLL_MS = 3000;
/** Meldet sich der Dienst länger nicht (er prüft stündlich), stimmt etwas nicht. */
const SILENT_AFTER_MS = 3 * 60 * 60 * 1000;

const short = (commit: string | null) => commit?.slice(0, 7) ?? "unbekannt";

const berlinDateTime = (iso: string | null) => {
  if (!iso) return "–";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
};

const RUN_LABELS: Record<RunState, { label: string; color: string }> = {
  laeuft: { label: "läuft", color: "blue" },
  ok: { label: "erfolgreich", color: "green" },
  fehler: { label: "fehlgeschlagen", color: "red" },
};

const isBusy = (state: UpdateState) =>
  state.pending || state.run?.state === "laeuft";

/**
 * Updates der App: welche Version läuft, was auf `main` neu ist, und ein
 * Knopf, der das Update beim Update-Dienst des Servers beauftragt. Solange
 * der Dienst arbeitet, fragt die Seite alle paar Sekunden nach seinem Stand
 * und zeigt sein Protokoll; während des Neustarts antwortet die App kurz
 * nicht.
 */
export function UpdatePanel({
  initialState,
  mayUpdate,
  onCheck,
  onUpdate,
}: UpdatePanelProps) {
  const [state, setState] = useState(initialState);
  const [restarting, setRestarting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [watching, setWatching] = useState(isBusy(initialState));
  const pageVersion = useRef(initialState.running);
  const { busy, error, setError, run } = useActionRunner();

  useEffect(() => {
    if (!watching) return;
    let stopped = false;
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/admin/aktualisierung/stand", {
          cache: "no-store",
        });
        if (!response.ok) throw new Error(String(response.status));
        const next = (await response.json()) as UpdateState;
        if (stopped) return;
        setRestarting(false);
        setState(next);
        if (!isBusy(next)) setWatching(false);
      } catch {
        // Während des Neustarts antwortet die App nicht; weiter nachfragen.
        if (!stopped) setRestarting(true);
      }
    }, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  });

  const check = async () => {
    const result = await run(onCheck);
    if (result && !result.error) {
      setState((current) => ({ ...current, pending: true }));
      setWatching(true);
    }
  };

  const update = async (): Promise<ActionResult> => {
    if (!state.latest) return { error: "Unbekannte Version." };
    const result = await onUpdate(state.latest);
    if (!result.error) {
      setState((current) => ({ ...current, pending: true }));
      setWatching(true);
    }
    return result;
  };

  if (!state.installed) {
    return (
      <Alert color="gray" title="Update-Dienst nicht eingerichtet">
        Updates aus dem Admin brauchen den Update-Dienst auf dem Server. Er wird
        mit <Code>deploy/update-dienst-einrichten.sh</Code> eingerichtet (siehe
        README, „Updates aus dem Admin“). Bis dahin wie bisher per SSH
        aktualisieren.
      </Alert>
    );
  }

  const working = isBusy(state);
  const silent =
    state.checkedAt !== null &&
    Date.now() - new Date(state.checkedAt).getTime() > SILENT_AFTER_MS;
  const updated =
    state.run?.state === "ok" &&
    state.running !== null &&
    state.running !== pageVersion.current;

  return (
    <Stack>
      <Paper withBorder p="md">
        <Stack gap="sm">
          <Title order={3}>Version</Title>
          <Text size="sm">
            Läuft: <Code>{short(state.running ?? state.checkedOut)}</Code>
            {" · "}Neueste auf main: <Code>{short(state.latest)}</Code>
            {" · "}Geprüft: {berlinDateTime(state.checkedAt)}
          </Text>
          {silent && (
            <Text size="sm" c="orange">
              Der Update-Dienst hat sich seit {berlinDateTime(state.checkedAt)}{" "}
              nicht gemeldet. Läuft er noch? (systemctl status
              einsatz-update-pruefen.timer)
            </Text>
          )}
          {state.updateAvailable ? (
            <>
              <Text size="sm" fw={500}>
                Neu seit der laufenden Version:
              </Text>
              {state.newCommits.length > 0 ? (
                <List size="sm" spacing={2}>
                  {state.newCommits.map((commit) => (
                    <List.Item key={commit.commit}>
                      {commit.title}{" "}
                      <Text span size="xs" c="dimmed">
                        ({short(commit.commit)}, {berlinDateTime(commit.date)})
                      </Text>
                    </List.Item>
                  ))}
                </List>
              ) : (
                <Text size="sm" c="dimmed">
                  Keine Liste der Änderungen.
                </Text>
              )}
            </>
          ) : (
            <Text size="sm" c="green">
              Die App ist auf dem neuesten Stand.
            </Text>
          )}
          {!mayUpdate && (
            <Text size="sm" c="orange">
              Aktualisieren nur nach Anmeldung mit zweitem Faktor. Bitte ab- und
              neu anmelden.
            </Text>
          )}
          <ErrorAlert error={error} onClose={() => setError(null)} />
          <Group>
            <Button
              variant="default"
              onClick={check}
              loading={busy}
              disabled={working}
            >
              Jetzt prüfen
            </Button>
            <Button
              color="blue"
              onClick={() => setConfirming(true)}
              disabled={!mayUpdate || working || !state.updateAvailable}
            >
              Aktualisieren
            </Button>
          </Group>
        </Stack>
      </Paper>

      {(state.run || state.pending) && (
        <Paper withBorder p="md">
          <Stack gap="sm">
            <Group justify="space-between">
              <Title order={3}>Letztes Update</Title>
              {state.pending && state.run?.state !== "laeuft" ? (
                <Badge color="gray">wartet auf den Dienst</Badge>
              ) : (
                state.run && (
                  <Badge color={RUN_LABELS[state.run.state].color}>
                    {RUN_LABELS[state.run.state].label}
                  </Badge>
                )
              )}
            </Group>
            {state.run && (
              <Text size="sm">
                Auf <Code>{short(state.run.target)}</Code>, begonnen{" "}
                {berlinDateTime(state.run.startedAt)}
                {state.run.endedAt &&
                  `, beendet ${berlinDateTime(state.run.endedAt)}`}
                {state.run.message && ` – ${state.run.message}`}
              </Text>
            )}
            {restarting && (
              <Text size="sm" c="blue">
                Die App startet gerade neu …
              </Text>
            )}
            {updated && (
              <Alert color="green" title="Aktualisiert">
                <Stack gap="xs" align="flex-start">
                  Die neue Version läuft. Offene Seiten zeigen sie erst nach dem
                  Neuladen.
                  <Button size="xs" onClick={() => window.location.reload()}>
                    Seite neu laden
                  </Button>
                </Stack>
              </Alert>
            )}
            {state.log && (
              <ScrollArea.Autosize mah={360}>
                <Code block aria-label="Protokoll">
                  {state.log}
                </Code>
              </ScrollArea.Autosize>
            )}
          </Stack>
        </Paper>
      )}

      <ConfirmationModal
        opened={confirming}
        onClose={() => setConfirming(false)}
        title="App aktualisieren?"
        confirmLabel="Aktualisieren"
        onConfirm={update}
      >
        <Text size="sm">
          Der Server sichert zuerst die Datenbank, baut dann die Version{" "}
          <Code>{short(state.latest)}</Code> und startet die App neu. Das dauert
          einige Minuten; während des Neustarts ist die App etwa eine Minute
          nicht erreichbar. Laufende Einsätze vorher warnen.
        </Text>
      </ConfirmationModal>
    </Stack>
  );
}
