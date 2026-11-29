"use client";

import {
  Alert,
  Badge,
  Button,
  Group,
  NativeSelect,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import type { Role } from "@/server/auth/users";

export interface AccountSummary {
  id: string;
  username: string;
  role: Role;
  active: boolean;
  /** Bis wann die Passwort-Anmeldung gesperrt ist (ISO-Zeit), sonst `null`. */
  lockedUntil: string | null;
  /** Ob die Zwei-Faktor-Anmeldung eingerichtet ist. */
  twoFactor: boolean;
}

export interface UserAdminPanelProps {
  accounts: AccountSummary[];
  onCreate: (
    username: string,
    password: string,
    role: Role,
  ) => Promise<ActionResult>;
  onSetRole: (id: string, role: Role) => Promise<ActionResult>;
  onResetPassword: (id: string, password: string) => Promise<ActionResult>;
  onSetActive: (id: string, active: boolean) => Promise<ActionResult>;
  onUnlock: (id: string) => Promise<ActionResult>;
  onResetTwoFactor: (id: string) => Promise<ActionResult>;
  /** Das eigene Konto lässt sich nicht deaktivieren. */
  currentUserId?: string;
}

const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  fuehrung: "Führung",
  mitarbeit: "Mitarbeit",
  einsatzleiter_mobil: "Einsatzleiter mobil",
};

/**
 * Was sich wählen lässt. Einsatzleiter mobil meldet sich nur per Passkey an
 * und kommt mit Schritt 3 von Backlog 02 dazu.
 */
const SELECTABLE_ROLES: Role[] = ["admin", "fuehrung", "mitarbeit"];

const berlinTime = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    timeStyle: "short",
  }).format(new Date(iso));

const roleOptions = (current?: Role) =>
  (current && !SELECTABLE_ROLES.includes(current)
    ? [...SELECTABLE_ROLES, current]
    : SELECTABLE_ROLES
  ).map((role) => ({ value: role, label: ROLE_LABELS[role] }));

export function UserAdminPanel({
  accounts,
  onCreate,
  onSetRole,
  onResetPassword,
  onSetActive,
  onUnlock,
  onResetTwoFactor,
  currentUserId,
}: UserAdminPanelProps) {
  const [error, setError] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("mitarbeit");
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [resetValue, setResetValue] = useState("");
  // Bleibt nach dem Schließen gesetzt, damit der Name beim Ausblenden
  // stehen bleibt.
  const [deactivateTarget, setDeactivateTarget] =
    useState<AccountSummary | null>(null);
  const [deactivateAsked, setDeactivateAsked] = useState(false);
  // Wie beim Deaktivieren bleibt die Anfrage nach dem Schließen gesetzt.
  const [roleChange, setRoleChange] = useState<{
    account: AccountSummary;
    role: Role;
  } | null>(null);
  const [roleChangeAsked, setRoleChangeAsked] = useState(false);
  const [resetTarget, setResetTarget] = useState<AccountSummary | null>(null);
  const [resetAsked, setResetAsked] = useState(false);
  const [pending, setPending] = useState(false);

  const run = async (action: Promise<ActionResult>): Promise<ActionResult> => {
    setPending(true);
    try {
      const result = await action;
      setError(result.error ?? null);
      return result;
    } finally {
      setPending(false);
    }
  };

  const create = async () => {
    const result = await run(onCreate(username, password, role));
    if (!result.error) {
      setUsername("");
      setPassword("");
      setRole("mitarbeit");
    }
  };

  const submitReset = async (id: string) => {
    const result = await run(onResetPassword(id, resetValue));
    if (!result.error) {
      setResettingId(null);
      setResetValue("");
    }
  };

  return (
    <Stack>
      {error && (
        <Alert color="red" role="alert">
          {error}
        </Alert>
      )}

      <Paper withBorder p="md">
        <Stack>
          <Title order={4}>Konto anlegen</Title>
          <TextInput
            label="Nutzername"
            value={username}
            onChange={(e) => setUsername(e.currentTarget.value)}
            required
          />
          <PasswordInput
            label="Start-Passwort"
            description="12 Zeichen bis 72 Byte, nicht der Nutzername."
            value={password}
            onChange={(e) => setPassword(e.currentTarget.value)}
            required
          />
          <NativeSelect
            label="Rolle"
            data={roleOptions()}
            value={role}
            onChange={(e) => setRole(e.currentTarget.value as Role)}
          />
          <Button onClick={create} w="fit-content" disabled={pending}>
            Konto anlegen
          </Button>
        </Stack>
      </Paper>

      <Stack gap="sm">
        {accounts.map((account) => (
          <Paper
            key={account.id}
            data-account
            withBorder
            p="sm"
            opacity={account.active ? 1 : 0.6}
          >
            <Group justify="space-between" wrap="nowrap">
              <Group gap="xs" miw={0}>
                <Text fw={600} style={{ overflowWrap: "anywhere" }}>
                  {account.username}
                </Text>
                <Badge color={account.role === "admin" ? "drk" : "gray"}>
                  {ROLE_LABELS[account.role]}
                </Badge>
                {!account.active && (
                  <Badge color="gray" variant="outline">
                    deaktiviert
                  </Badge>
                )}
                {account.twoFactor && (
                  <Badge color="green" variant="light">
                    2FA aktiv
                  </Badge>
                )}
                {account.lockedUntil && (
                  <Badge color="orange" variant="light">
                    gesperrt bis {berlinTime(account.lockedUntil)}
                  </Badge>
                )}
              </Group>
              <Group gap="xs">
                <NativeSelect
                  size="xs"
                  aria-label={`Rolle von ${account.username}`}
                  data={roleOptions(account.role)}
                  value={account.role}
                  disabled={pending}
                  onChange={(e) => {
                    setError(null);
                    setRoleChange({
                      account,
                      role: e.currentTarget.value as Role,
                    });
                    setRoleChangeAsked(true);
                  }}
                />
                {account.twoFactor && account.id !== currentUserId && (
                  <Button
                    size="xs"
                    variant="light"
                    disabled={pending}
                    onClick={() => {
                      setError(null);
                      setResetTarget(account);
                      setResetAsked(true);
                    }}
                  >
                    2FA zurücksetzen
                  </Button>
                )}
                {account.lockedUntil && account.id !== currentUserId && (
                  <Button
                    size="xs"
                    variant="light"
                    disabled={pending}
                    onClick={() => run(onUnlock(account.id))}
                  >
                    Sperre aufheben
                  </Button>
                )}
                <Button
                  size="xs"
                  variant="light"
                  disabled={pending}
                  onClick={() => {
                    setResettingId(account.id);
                    setResetValue("");
                  }}
                >
                  Passwort zurücksetzen
                </Button>
                {account.id === currentUserId ? null : account.active ? (
                  <Button
                    size="xs"
                    variant="light"
                    color="red"
                    disabled={pending}
                    onClick={() => {
                      setError(null);
                      setDeactivateTarget(account);
                      setDeactivateAsked(true);
                    }}
                  >
                    Deaktivieren
                  </Button>
                ) : (
                  <Button
                    size="xs"
                    variant="light"
                    disabled={pending}
                    onClick={() => run(onSetActive(account.id, true))}
                  >
                    Reaktivieren
                  </Button>
                )}
              </Group>
            </Group>
            {resettingId === account.id && (
              <Group mt="xs" gap="xs">
                <PasswordInput
                  aria-label="Neues Passwort"
                  value={resetValue}
                  onChange={(e) => setResetValue(e.currentTarget.value)}
                />
                <Button
                  size="xs"
                  disabled={pending}
                  onClick={() => submitReset(account.id)}
                >
                  Setzen
                </Button>
              </Group>
            )}
          </Paper>
        ))}
      </Stack>

      <ConfirmationModal
        opened={roleChangeAsked}
        onClose={() => setRoleChangeAsked(false)}
        title="Rolle ändern"
        confirmLabel="Rolle ändern"
        onConfirm={async () =>
          roleChange ? onSetRole(roleChange.account.id, roleChange.role) : {}
        }
      >
        {roleChange && (
          <Stack gap="xs">
            <Text style={{ overflowWrap: "anywhere" }}>
              Die Rolle von <strong>{roleChange.account.username}</strong> wird
              von {ROLE_LABELS[roleChange.account.role]} auf{" "}
              {ROLE_LABELS[roleChange.role]} geändert. Alle Sitzungen von{" "}
              {roleChange.account.username} enden.
            </Text>
            {roleChange.account.role === "mitarbeit" && (
              <Text fw={600} style={{ overflowWrap: "anywhere" }}>
                Alle Zuweisungen von {roleChange.account.username} zu
                Rahmeneinsätzen enden; kommt die Rolle Mitarbeit zurück, muss
                neu zugewiesen werden.
              </Text>
            )}
            {roleChange.account.id === currentUserId && (
              <Text fw={600}>
                Das ist dein eigenes Konto: Du wirst sofort abgemeldet und hast
                danach nur noch die Rechte der neuen Rolle.
              </Text>
            )}
          </Stack>
        )}
      </ConfirmationModal>

      <ConfirmationModal
        opened={resetAsked}
        onClose={() => setResetAsked(false)}
        title="Zwei-Faktor-Anmeldung zurücksetzen"
        confirmLabel="Zurücksetzen"
        onConfirm={async () =>
          resetTarget ? onResetTwoFactor(resetTarget.id) : {}
        }
      >
        <Text style={{ overflowWrap: "anywhere" }}>
          TOTP und Wiederherstellungscodes von{" "}
          <strong>{resetTarget?.username}</strong> werden gelöscht, alle
          Sitzungen enden. Ist der zweite Faktor Pflicht, wird er bei der
          nächsten Anmeldung neu eingerichtet.
        </Text>
      </ConfirmationModal>

      <ConfirmationModal
        opened={deactivateAsked}
        onClose={() => setDeactivateAsked(false)}
        title="Konto deaktivieren"
        confirmLabel="Deaktivieren"
        onConfirm={async () =>
          deactivateTarget ? onSetActive(deactivateTarget.id, false) : {}
        }
      >
        <Text style={{ overflowWrap: "anywhere" }}>
          Das Konto <strong>{deactivateTarget?.username}</strong> wird
          deaktiviert, alle seine Sitzungen enden. Es lässt sich später
          reaktivieren.
        </Text>
      </ConfirmationModal>
    </Stack>
  );
}
