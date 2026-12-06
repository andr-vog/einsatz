"use client";

import {
  Badge,
  Button,
  Checkbox,
  Code,
  Group,
  Modal,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import { useState } from "react";
import QRCode from "react-qr-code";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import { useClipboardCopy } from "@/map/useClipboardCopy";
import { formatBerlinShort } from "@/time/berlin-clock";

export interface HelferItem {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  displayName: string;
  organizationalUnitId: string;
  organizationalUnit: string;
  email: string | null;
  active: boolean;
  hasAccess: boolean;
  invitationUntil: string | null;
}

export interface HelferUnit {
  id: string;
  name: string;
  abbreviation: string;
}

export interface HelferInput {
  firstName: string;
  lastName: string;
  organizationalUnitId: string;
  email: string | null;
}

export interface ImportResult extends ActionResult {
  created?: string[];
  skipped?: string[];
  unreadable?: string[];
}

export interface HelferPanelProps {
  helfer: HelferItem[];
  /** Gliederungen mit Kürzel; nur ihnen lassen sich Helfer zuordnen. */
  units: HelferUnit[];
  /** Ob der Versand per E-Mail eingerichtet ist. */
  mailAvailable: boolean;
  onCreate: (input: HelferInput) => Promise<ActionResult>;
  onImport: (input: {
    organizationalUnitId: string;
    text: string;
  }) => Promise<ImportResult>;
  onUpdate: (id: string, input: HelferInput) => Promise<ActionResult>;
  onSetActive: (id: string, active: boolean) => Promise<ActionResult>;
  onInvite: (
    id: string,
  ) => Promise<ActionResult & { token?: string; expiresAt?: string }>;
  onMailInvitation: (id: string) => Promise<ActionResult>;
}

/** Die Adresse hinter einer Einladung, auf diesem Server. */
export const invitationUrl = (token: string) =>
  `${typeof window !== "undefined" ? window.location.origin : ""}/einladung/${token}`;

/**
 * Helfer vorab anlegen (auch als Liste), ändern, einladen, deaktivieren. Der
 * Nutzername folgt dem Schema Kürzel + Vorname + Nachname und ändert sich
 * danach nicht mehr.
 */
export function HelferPanel(props: HelferPanelProps) {
  const { helfer, units, onSetActive } = props;
  const [unitFilter, setUnitFilter] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<HelferItem | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [inviting, setInviting] = useState<HelferItem | null>(null);
  const toggle = useActionRunner();
  const shown = helfer.filter(
    (h) =>
      (h.active || showInactive) &&
      (!unitFilter || h.organizationalUnitId === unitFilter),
  );
  const unitOptions = units.map((u) => ({
    value: u.id,
    label: `${u.name} (${u.abbreviation})`,
  }));

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Helfer</Title>
        <Group gap="xs">
          <Button
            variant="default"
            disabled={units.length === 0}
            onClick={() => setImporting(true)}
          >
            Liste einfügen
          </Button>
          <Button
            disabled={units.length === 0}
            onClick={() => setEditing("new")}
          >
            Helfer anlegen
          </Button>
        </Group>
      </Group>
      {units.length === 0 && (
        <Text size="sm" c="dimmed">
          Helfer gehören zu einer Gliederung mit Kürzel. Bitte zuerst in den
          Stammdaten bei den Gliederungen ein Kürzel eintragen (z. B. STM).
        </Text>
      )}
      <Group>
        <Select
          aria-label="Gliederung"
          placeholder="Alle Gliederungen"
          data={unitOptions}
          value={unitFilter}
          onChange={setUnitFilter}
          clearable
        />
        <Checkbox
          label="Deaktivierte zeigen"
          checked={showInactive}
          onChange={(e) => setShowInactive(e.currentTarget.checked)}
        />
      </Group>
      <ErrorAlert error={toggle.error} onClose={() => toggle.setError(null)} />
      {shown.length === 0 ? (
        <Text c="dimmed">Keine Helfer.</Text>
      ) : (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Name</Table.Th>
              <Table.Th>Nutzername</Table.Th>
              <Table.Th>Zugang</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {shown.map((h) => (
              <Table.Tr key={h.id}>
                <Table.Td>{h.displayName}</Table.Td>
                <Table.Td>{h.username}</Table.Td>
                <Table.Td>
                  <AccessBadge helfer={h} />
                </Table.Td>
                <Table.Td>
                  <Group gap="xs" justify="flex-end" wrap="nowrap">
                    <Button
                      size="xs"
                      variant="subtle"
                      onClick={() => setEditing(h)}
                    >
                      Bearbeiten
                    </Button>
                    {h.active && !h.hasAccess && (
                      <Button
                        size="xs"
                        variant="subtle"
                        onClick={() => setInviting(h)}
                      >
                        Einladen
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant="subtle"
                      color={h.active ? "red" : "blue"}
                      disabled={toggle.busy}
                      onClick={() =>
                        toggle.run(() => onSetActive(h.id, !h.active))
                      }
                    >
                      {h.active ? "Deaktivieren" : "Reaktivieren"}
                    </Button>
                  </Group>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      <Modal
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "Helfer anlegen" : "Helfer bearbeiten"}
      >
        {editing !== null && (
          <HelferForm
            initial={editing === "new" ? null : editing}
            units={unitOptions}
            onSubmit={async (input) => {
              const result =
                editing === "new"
                  ? await props.onCreate(input)
                  : await props.onUpdate(editing.id, input);
              if (!result.error) setEditing(null);
              return result;
            }}
          />
        )}
      </Modal>
      <Modal
        opened={importing}
        onClose={() => setImporting(false)}
        title="Liste einfügen"
      >
        {importing && (
          <ImportForm units={unitOptions} onImport={props.onImport} />
        )}
      </Modal>
      <InvitationModal
        helfer={inviting}
        mailAvailable={props.mailAvailable}
        onInvite={props.onInvite}
        onMail={props.onMailInvitation}
        onClose={() => setInviting(null)}
      />
    </Stack>
  );
}

function AccessBadge({ helfer }: { helfer: HelferItem }) {
  if (!helfer.active) {
    return (
      <Badge color="gray" size="sm">
        deaktiviert
      </Badge>
    );
  }
  if (helfer.hasAccess) {
    return (
      <Badge color="green" size="sm">
        Zugang
      </Badge>
    );
  }
  if (helfer.invitationUntil) {
    return (
      <Badge color="blue" size="sm" variant="light">
        eingeladen bis {formatBerlinShort(helfer.invitationUntil)}
      </Badge>
    );
  }
  return (
    <Badge color="gray" size="sm" variant="light">
      ohne Zugang
    </Badge>
  );
}

function HelferForm({
  initial,
  units,
  onSubmit,
}: {
  initial: HelferItem | null;
  units: { value: string; label: string }[];
  onSubmit: (input: HelferInput) => Promise<ActionResult>;
}) {
  const [firstName, setFirstName] = useState(initial?.firstName ?? "");
  const [lastName, setLastName] = useState(initial?.lastName ?? "");
  const [unitId, setUnitId] = useState<string | null>(
    initial?.organizationalUnitId ?? units[0]?.value ?? null,
  );
  const [email, setEmail] = useState(initial?.email ?? "");
  const submit = useActionRunner();

  return (
    <Stack>
      <TextInput
        label="Vorname"
        value={firstName}
        onChange={(e) => setFirstName(e.currentTarget.value)}
        required
      />
      <TextInput
        label="Nachname"
        value={lastName}
        onChange={(e) => setLastName(e.currentTarget.value)}
        required
      />
      <Select
        label="Gliederung"
        data={units}
        value={unitId}
        onChange={setUnitId}
        allowDeselect={false}
        required
      />
      <TextInput
        label="E-Mail"
        description="Freiwillig; für die Einladung per E-Mail."
        type="email"
        value={email}
        onChange={(e) => setEmail(e.currentTarget.value)}
      />
      {initial && (
        <Text size="xs" c="dimmed">
          Der Nutzername „{initial.username}“ bleibt, auch wenn sich Name oder
          Gliederung ändern.
        </Text>
      )}
      <ErrorAlert error={submit.error} onClose={() => submit.setError(null)} />
      <Group justify="flex-end">
        <Button
          loading={submit.busy}
          onClick={() =>
            submit.run(() =>
              onSubmit({
                firstName,
                lastName,
                organizationalUnitId: unitId ?? "",
                email: email.trim() || null,
              }),
            )
          }
        >
          {initial ? "Speichern" : "Anlegen"}
        </Button>
      </Group>
    </Stack>
  );
}

function ImportForm({
  units,
  onImport,
}: {
  units: { value: string; label: string }[];
  onImport: HelferPanelProps["onImport"];
}) {
  const [unitId, setUnitId] = useState<string | null>(units[0]?.value ?? null);
  const [text, setText] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const submit = useActionRunner();

  return (
    <Stack>
      <Select
        label="Gliederung"
        data={units}
        value={unitId}
        onChange={setUnitId}
        allowDeselect={false}
      />
      <Textarea
        label="Namen"
        description="Eine Person je Zeile, „Vorname Nachname“ oder „Nachname, Vorname“. Wer schon angelegt ist, wird übersprungen."
        rows={8}
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
      />
      <ErrorAlert error={submit.error} onClose={() => submit.setError(null)} />
      {result && !result.error && (
        <Stack gap={4}>
          <Text size="sm">
            {result.created?.length ?? 0} angelegt
            {result.created?.length ? `: ${result.created.join(", ")}` : ""}
          </Text>
          {(result.skipped?.length ?? 0) > 0 && (
            <Text size="sm" c="dimmed">
              Schon vorhanden: {result.skipped?.join(", ")}
            </Text>
          )}
          {(result.unreadable?.length ?? 0) > 0 && (
            <Text size="sm" c="red">
              Nicht lesbar: {result.unreadable?.join(", ")}
            </Text>
          )}
        </Stack>
      )}
      <Group justify="flex-end">
        <Button
          loading={submit.busy}
          onClick={async () => {
            const answer = await submit.run(() =>
              onImport({ organizationalUnitId: unitId ?? "", text }),
            );
            if (answer && !answer.error) {
              setResult(answer);
              setText("");
            }
          }}
        >
          Anlegen
        </Button>
      </Group>
    </Stack>
  );
}

function InvitationModal({
  helfer,
  mailAvailable,
  onInvite,
  onMail,
  onClose,
}: {
  helfer: HelferItem | null;
  mailAvailable: boolean;
  onInvite: HelferPanelProps["onInvite"];
  onMail: HelferPanelProps["onMailInvitation"];
  onClose: () => void;
}) {
  const [link, setLink] = useState<{ token: string; until: string } | null>(
    null,
  );
  const [mailed, setMailed] = useState(false);
  const runner = useActionRunner();
  const { status, copy } = useClipboardCopy();
  const close = () => {
    setLink(null);
    setMailed(false);
    runner.setError(null);
    onClose();
  };
  const url = link ? invitationUrl(link.token) : "";

  return (
    <Modal
      opened={helfer !== null}
      onClose={close}
      title={helfer ? `${helfer.displayName} einladen` : ""}
      centered
    >
      {helfer && (
        <Stack>
          <Text size="sm">
            Mit der Einladung setzt {helfer.firstName} ein Passwort und meldet
            sich danach als „{helfer.username}“ an. Sie gilt 7 Tage und einmal;
            eine neue ersetzt die alte.
          </Text>
          <ErrorAlert
            error={runner.error}
            onClose={() => runner.setError(null)}
          />
          {mailed && (
            <Text size="sm" c="green">
              Einladung an {helfer.email} verschickt.
            </Text>
          )}
          {link ? (
            <>
              <Group justify="center" role="img" aria-label="QR-Code Einladung">
                <QRCode value={url} size={200} />
              </Group>
              <Code
                block
                style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}
              >
                {url}
              </Code>
              <Text size="xs" c="dimmed">
                Gültig bis {formatBerlinShort(link.until)}; nur jetzt zu sehen.
              </Text>
              <Group justify="space-between">
                <Button variant="default" onClick={() => copy(url)}>
                  {status === "copied" ? "Kopiert" : "Adresse kopieren"}
                </Button>
                <Button onClick={close}>Fertig</Button>
              </Group>
            </>
          ) : (
            <Group justify="flex-end">
              {mailAvailable && helfer.email && (
                <Button
                  variant="default"
                  loading={runner.busy}
                  onClick={async () => {
                    const answer = await runner.run(() => onMail(helfer.id));
                    if (answer && !answer.error) setMailed(true);
                  }}
                >
                  Per E-Mail schicken
                </Button>
              )}
              <Button
                loading={runner.busy}
                onClick={async () => {
                  let created: { token?: string; expiresAt?: string } = {};
                  await runner.run(async () => {
                    const answer = await onInvite(helfer.id);
                    created = answer;
                    return answer;
                  });
                  if (created.token && created.expiresAt) {
                    setMailed(false);
                    setLink({ token: created.token, until: created.expiresAt });
                  }
                }}
              >
                Link und QR-Code zeigen
              </Button>
            </Group>
          )}
        </Stack>
      )}
    </Modal>
  );
}
