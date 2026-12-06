"use client";

import { Badge, Button, Code, Group, Stack, Text, Title } from "@mantine/core";
import QRCode from "react-qr-code";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import { useClipboardCopy } from "@/map/useClipboardCopy";
import { formatBerlinShort } from "@/time/berlin-clock";

export interface RegistrationPanelProps {
  /** Der gültige Registrierungs-QR, sonst null. */
  code: string | null;
  /** Registrierungen auf den Namen vorab angelegter Helfer, die auf Bestätigung warten. */
  pending: { id: string; displayName: string; username: string; at: string }[];
  /** Wer anwesend ist. */
  present: {
    userId: string;
    displayName: string;
    username: string;
    since: string;
    newlyRegistered: boolean;
  }[];
  onCreate: () => Promise<ActionResult>;
  onRevoke: () => Promise<ActionResult>;
  onResolve: (
    registrationId: string,
    confirm: boolean,
  ) => Promise<ActionResult>;
  /** Abgeschlossener Rahmeneinsatz: nur die Liste. */
  readOnly?: boolean;
}

/** Die Adresse hinter dem Registrierungs-QR, auf diesem Server. */
export const registrationUrl = (code: string) =>
  `${typeof window !== "undefined" ? window.location.origin : ""}/registrieren/${code}`;

/**
 * Registrierungs-QR und Anwesenheit eines Rahmeneinsatzes (Spezifikation 24):
 * Helfer scannen den QR, legen ein Konto an oder melden sich als anwesend.
 * Wer sich auf den Namen eines vorab angelegten Helfers registriert, wartet
 * hier auf Bestätigung.
 */
export function RegistrationPanel({
  code,
  pending,
  present,
  onCreate,
  onRevoke,
  onResolve,
  readOnly = false,
}: RegistrationPanelProps) {
  const action = useActionRunner();
  const { status, copy } = useClipboardCopy();
  const url = code ? registrationUrl(code) : "";

  return (
    <Stack gap="md">
      <ErrorAlert error={action.error} onClose={() => action.setError(null)} />
      {!readOnly &&
        (code ? (
          <Stack gap="xs">
            <Text size="sm">
              Helfer scannen den Code mit dem eigenen Handy: Neue legen ein
              Konto an, Angemeldete melden sich als anwesend. Sehen können sie
              erst etwas, wenn sie eingeteilt sind.
            </Text>
            <Group justify="center" role="img" aria-label="Registrierungs-QR">
              <QRCode value={url} size={220} />
            </Group>
            <Code
              block
              style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}
            >
              {url}
            </Code>
            <Group justify="space-between">
              <Button variant="default" size="xs" onClick={() => copy(url)}>
                {status === "copied" ? "Kopiert" : "Adresse kopieren"}
              </Button>
              <Group gap="xs">
                <Button
                  variant="default"
                  size="xs"
                  disabled={action.busy}
                  onClick={() => action.run(onCreate)}
                >
                  Neuer Code
                </Button>
                <Button
                  variant="subtle"
                  color="red"
                  size="xs"
                  disabled={action.busy}
                  onClick={() => action.run(onRevoke)}
                >
                  Widerrufen
                </Button>
              </Group>
            </Group>
          </Stack>
        ) : (
          <Stack gap="xs" align="flex-start">
            <Text size="sm">
              Mit einem Registrierungs-QR melden sich Helfer vor Ort selbst an.
              Er gilt bis zum Abschluss oder bis du ihn widerrufst.
            </Text>
            <Button loading={action.busy} onClick={() => action.run(onCreate)}>
              Registrierungs-QR erzeugen
            </Button>
          </Stack>
        ))}

      {pending.length > 0 && (
        <Stack gap="xs">
          <Title order={5}>Wartet auf Bestätigung</Title>
          <Text size="xs" c="dimmed">
            Diese Namen sind schon als Helfer angelegt. Bitte bestätigen, wenn
            es wirklich diese Person ist; erst dann gilt ihr Passwort.
          </Text>
          {pending.map((p) => (
            <Group key={p.id} justify="space-between" wrap="nowrap">
              <Text style={{ overflowWrap: "anywhere" }}>
                {p.displayName}{" "}
                <Text span size="xs" c="dimmed">
                  {formatBerlinShort(p.at)}
                </Text>
              </Text>
              {!readOnly && (
                <Group gap="xs" wrap="nowrap">
                  <Button
                    size="xs"
                    disabled={action.busy}
                    onClick={() => action.run(() => onResolve(p.id, true))}
                  >
                    Bestätigen
                  </Button>
                  <Button
                    size="xs"
                    variant="subtle"
                    color="red"
                    disabled={action.busy}
                    onClick={() => action.run(() => onResolve(p.id, false))}
                  >
                    Ablehnen
                  </Button>
                </Group>
              )}
            </Group>
          ))}
        </Stack>
      )}

      <Stack gap="xs">
        <Title order={5}>Anwesend ({present.length})</Title>
        {present.length === 0 ? (
          <Text size="sm" c="dimmed">
            Noch niemand.
          </Text>
        ) : (
          present.map((p) => (
            <Group key={p.userId} justify="space-between" wrap="nowrap">
              <Group gap={6} wrap="nowrap">
                <Text style={{ overflowWrap: "anywhere" }}>
                  {p.displayName}
                </Text>
                {p.newlyRegistered && (
                  <Badge size="xs" variant="light">
                    neu registriert
                  </Badge>
                )}
              </Group>
              <Text size="xs" c="dimmed">
                seit {formatBerlinShort(p.since)}
              </Text>
            </Group>
          ))
        )}
      </Stack>
    </Stack>
  );
}
