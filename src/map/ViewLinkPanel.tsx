"use client";

import {
  Box,
  Button,
  Group,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import QRCode from "react-qr-code";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { useNotifyingActionRunner } from "@/app/useNotifyingActionRunner";
import { formatBerlinShort } from "@/time/berlin-clock";
import {
  VIEW_LINK_DURATIONS,
  viewLinkState,
} from "@/viewlinks/view-link-state";
import { VIEW_LINKS } from "./notification-sources";
import { useClipboardCopy } from "./useClipboardCopy";

export interface ViewLinkItem {
  id: string;
  label: string;
  createdBy: string | null;
  expiresAt: string;
  revokedAt: string | null;
  revokedBy: string | null;
  /**
   * Nur direkt nach dem Erzeugen bekannt: Die Datenbank hält bloß einen Hash,
   * danach lässt sich der Link nicht mehr kopieren.
   */
  token?: string;
}

/** Antwort auf „Ansichtslink erzeugen“: bei Erfolg der neue Link mit Token. */
export interface CreateViewLinkResult extends ActionResult {
  id?: string;
  token?: string;
}

export interface ViewLinkPanelProps {
  links: ViewLinkItem[];
  onCreate: (
    label: string,
    validHours: number,
  ) => Promise<CreateViewLinkResult>;
  onRevoke: (id: string) => Promise<ActionResult>;
}

const viewUrl = (token: string): string => {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/view/${token}`;
};

export function ViewLinkPanel({
  links,
  onCreate,
  onRevoke,
}: ViewLinkPanelProps) {
  const [label, setLabel] = useState("");
  const [validHours, setValidHours] = useState(VIEW_LINK_DURATIONS[0].hours);
  // Tokens der hier eben erzeugten Links; nur solange das Panel offen ist.
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const {
    busy: creating,
    run,
    closeError,
  } = useNotifyingActionRunner(VIEW_LINKS);
  // Bleibt nach dem Schließen gesetzt, damit der Titel beim Ausblenden
  // stehen bleibt.
  const [deleteTarget, setDeleteTarget] = useState<ViewLinkItem | null>(null);
  const [deleteAsked, setDeleteAsked] = useState(false);

  const create = async () => {
    const result = await run(() => onCreate(label.trim(), validHours));
    if (result && !result.error) {
      setLabel("");
      const { id, token } = result as CreateViewLinkResult;
      if (id && token) setTokens((known) => ({ ...known, [id]: token }));
    }
  };

  const revokeLink = async (): Promise<ActionResult> => {
    if (!deleteTarget) return {};
    closeError();
    return onRevoke(deleteTarget.id);
  };

  return (
    <Stack gap="md">
      <Group align="flex-end" gap="xs" wrap="nowrap">
        <TextInput
          label="Bezeichnung"
          placeholder="z. B. Leitstelle"
          value={label}
          onChange={(e) => setLabel(e.currentTarget.value)}
          style={{ flex: 1 }}
        />
        <Select
          label="Gültig"
          data={VIEW_LINK_DURATIONS.map((d) => ({
            value: String(d.hours),
            label: d.label,
          }))}
          value={String(validHours)}
          onChange={(value) => value && setValidHours(Number(value))}
          allowDeselect={false}
          w={190}
        />
      </Group>
      <Group justify="flex-end">
        <Button onClick={create} loading={creating}>
          Ansichtslink erzeugen
        </Button>
      </Group>

      {links.length === 0 ? (
        <Text size="sm" c="dimmed">
          Noch kein Ansichtslink. Bezeichnung eingeben und erzeugen, dann die
          URL oder den QR-Code gleich an die Mitleser geben: Später lässt sich
          der Link nicht mehr anzeigen.
        </Text>
      ) : (
        <Stack gap="xs">
          {links.map((link) => (
            <ViewLinkRow
              key={link.id}
              link={link}
              token={link.token ?? tokens[link.id]}
              onAskDelete={() => {
                closeError();
                setDeleteTarget(link);
                setDeleteAsked(true);
              }}
            />
          ))}
        </Stack>
      )}

      <ConfirmationModal
        stackId="ansichtslink-widerrufen"
        opened={deleteAsked}
        onClose={() => setDeleteAsked(false)}
        title={`Ansichtslink „${deleteTarget ? linkName(deleteTarget) : ""}“ widerrufen`}
        confirmLabel="Widerrufen"
        onConfirm={revokeLink}
      >
        Wer diesen Link hat, sieht die Lage sofort nicht mehr. Der Link bleibt
        als widerrufen in der Liste.
      </ConfirmationModal>
    </Stack>
  );
}

const linkName = (link: ViewLinkItem): string =>
  link.label.trim() || "Ansichtslink";

/** „gültig bis 04.12.26, 11:00 · anna“, „widerrufen 03.12.26, 19:00 · bernd“. */
export function viewLinkStatus(link: ViewLinkItem, now = new Date()): string {
  const state = viewLinkState(link, now);
  if (state === "widerrufen" && link.revokedAt) {
    return [`widerrufen ${formatBerlinShort(link.revokedAt)}`, link.revokedBy]
      .filter(Boolean)
      .join(" · ");
  }
  const until = formatBerlinShort(link.expiresAt);
  return [
    state === "gültig" ? `gültig bis ${until}` : `abgelaufen ${until}`,
    link.createdBy,
  ]
    .filter(Boolean)
    .join(" · ");
}

function ViewLinkRow({
  link,
  token,
  onAskDelete,
}: {
  link: ViewLinkItem;
  token: string | undefined;
  onAskDelete: () => void;
}) {
  const [qrOpen, setQrOpen] = useState(false);
  const { status: copyStatus, copy } = useClipboardCopy();
  const name = linkName(link);
  const valid = viewLinkState(link) === "gültig";
  const url = token && valid ? viewUrl(token) : null;

  return (
    <Box
      p="xs"
      style={{
        border: "1px solid var(--mantine-color-default-border)",
        borderRadius: "var(--mantine-radius-sm)",
      }}
    >
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Box style={{ flex: 1, minWidth: 0 }}>
          <Text size="sm" fw={500} truncate c={valid ? undefined : "dimmed"}>
            {name}
          </Text>
          <Text size="xs" c="dimmed">
            {viewLinkStatus(link)}
          </Text>
        </Box>
        <Group gap="xs" wrap="nowrap">
          {url && (
            <>
              <Button
                size="compact-xs"
                variant="subtle"
                aria-label={`${name} kopieren`}
                onClick={() => copy(url)}
              >
                {copyStatus === "copied" ? "kopiert" : "kopieren"}
              </Button>
              <Button
                size="compact-xs"
                variant="subtle"
                aria-label={`${name} QR`}
                onClick={() => setQrOpen((v) => !v)}
              >
                QR
              </Button>
            </>
          )}
          {valid && (
            <Button
              size="compact-xs"
              variant="subtle"
              color="red"
              aria-label={`${name} widerrufen`}
              onClick={onAskDelete}
            >
              widerrufen
            </Button>
          )}
        </Group>
      </Group>

      {url && (
        <Text size="xs" c="dimmed" mt={4}>
          Jetzt weitergeben: Später lässt sich dieser Link nicht mehr anzeigen.
        </Text>
      )}

      {url && copyStatus === "failed" && (
        <Text
          size="xs"
          c="red"
          role="alert"
          mt="xs"
          style={{ userSelect: "all" }}
        >
          Kopieren nicht möglich – Link manuell kopieren: {url}
        </Text>
      )}

      {url && qrOpen && (
        <Group
          justify="center"
          mt="xs"
          role="img"
          aria-label={`QR-Code ${name}`}
        >
          <QRCode value={url} size={160} />
        </Group>
      )}
    </Box>
  );
}
