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
import type { PasskeyView } from "@/app/account/PasskeyPanel";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import {
  DEVICE_KINDS,
  type DeviceKind,
  deviceKindLabel,
  isDeviceKind,
} from "@/devices/device-kinds";
import type { AccountRole, Role } from "@/server/auth/users";
import { AccountPasskeysModal } from "./AccountPasskeysModal";
import {
  type ConvertToHelferInput,
  ConvertToHelferModal,
} from "./ConvertToHelferModal";
import { SetupLinkModal } from "./SetupLinkModal";

export interface AccountSummary {
  id: string;
  username: string;
  role: AccountRole;
  /** Funktionskonto: seine Art („anzeige“, „uhs“, „bereitstellungsraum“). */
  deviceKind?: string | null;
  active: boolean;
  /** Bis wann die Passwort-Anmeldung gesperrt ist (ISO-Zeit), sonst `null`. */
  lockedUntil: string | null;
  /** Ob die Zwei-Faktor-Anmeldung eingerichtet ist. */
  twoFactor: boolean;
  passkeys: PasskeyView[];
  /** Bis wann ein offener Einrichtungslink gilt (ISO-Zeit), sonst `null`. */
  setupLinkUntil: string | null;
  /** Die E-Mail-Adresse (Admin, Führung), sonst `null`. */
  email?: string | null;
}

export interface UserAdminPanelProps {
  accounts: AccountSummary[];
  onCreate: (
    username: string,
    password: string,
    role: Role,
    deviceKind?: DeviceKind,
  ) => Promise<ActionResult>;
  onSetRole: (id: string, role: Role) => Promise<ActionResult>;
  onResetPassword: (id: string, password: string) => Promise<ActionResult>;
  onSetActive: (id: string, active: boolean) => Promise<ActionResult>;
  /** Löscht ein deaktiviertes Konto; der Name bleibt in den Protokollen. */
  onDelete: (id: string) => Promise<ActionResult>;
  onUnlock: (id: string) => Promise<ActionResult>;
  onResetTwoFactor: (id: string) => Promise<ActionResult>;
  onRemovePasskey: (id: string, passkeyId: string) => Promise<ActionResult>;
  onCreateSetupLink: (
    id: string,
  ) => Promise<ActionResult & { token?: string; expiresAt?: string }>;
  onRevokeSetupLink: (id: string) => Promise<ActionResult>;
  /** Setzt die E-Mail-Adresse eines Admin- oder Führungskontos; leer entfernt sie. */
  onSetEmail: (id: string, email: string) => Promise<ActionResult>;
  /** Das eigene Konto lässt sich nicht deaktivieren. */
  currentUserId?: string;
  /**
   * Konten mit alter Rolle (Mitarbeit, Einsatzleiter mobil) in Helfer
   * umwandeln (Spezifikation 24): Gliederungen mit Kürzel und die Action.
   */
  convert?: {
    units: { id: string; name: string; abbreviation: string }[];
    onConvert: (
      id: string,
      input: ConvertToHelferInput,
    ) => Promise<ActionResult>;
  };
}

const ROLE_LABELS: Record<AccountRole, string> = {
  admin: "Admin",
  fuehrung: "Führung",
  mitarbeit: "Mitarbeit (alte Rolle)",
  einsatzleiter_mobil: "Einsatzleiter mobil (alte Rolle)",
  helfer: "Helfer",
  funktion: "Funktionskonto",
};

/**
 * Neu vergeben werden nur Admin und Führung (Spezifikation 24): Wer nur in
 * einzelnen Diensten mitarbeitet, ist Helfer und wird eingeteilt. Dazu
 * Funktionskonten für ortsfeste Geräte, heute die Anzeige im ELW; sie
 * wechseln ihre Rolle nie.
 */
const SELECTABLE_ROLES: Role[] = ["admin", "fuehrung"];

/** Was „Konto anlegen“ anbietet: Rollen und die Arten der Funktionskonten. */
type Creatable = "admin" | "fuehrung" | DeviceKind;
const CREATABLE: { value: Creatable; label: string }[] = [
  { value: "admin", label: "Admin" },
  { value: "fuehrung", label: "Führung" },
  ...DEVICE_KINDS.map((kind) => ({
    value: kind,
    label: `${deviceKindLabel(kind)} (Funktionskonto)`,
  })),
];
/** Was ein Funktionskonto ist und wie es eingerichtet wird, je Art. */
const DEVICE_HINTS: Record<DeviceKind, string> = {
  anzeige:
    "Ohne Passwort: Eine Anzeige ist ein Gerät, etwa der Fernseher im ELW, und meldet sich nur per Passkey an. Nach dem Anlegen einen Einrichtungslink erzeugen und auf dem Gerät öffnen. Im Rahmeneinsatz teilt die Führung sie unter „Einteilung“ zu; dann zeigt sie das Dashboard.",
  uhs: "Ohne Passwort: Ein UHS-Tablet ist ein Gerät der UHS und meldet sich nur per Passkey an. Nach dem Anlegen einen Einrichtungslink erzeugen und auf dem Tablet öffnen. Im Rahmeneinsatz teilt die Führung es unter „Einteilung“ einer UHS zu; entsperrt wird es mit dem eigenen Namen und der persönlichen Tablet-PIN.",
  bereitstellungsraum:
    "Ohne Passwort: Ein BR-Tablet ist ein Gerät des Bereitstellungsraums und meldet sich nur per Passkey an. Nach dem Anlegen einen Einrichtungslink erzeugen und auf dem Tablet öffnen. Im Rahmeneinsatz teilt die Führung es unter „Einteilung“ einem Bereitstellungsraum zu; dann zeigt es die Raumansicht (Annahme und Abgang).",
};

const roleOf = (c: Creatable): Role =>
  c === "admin" || c === "fuehrung" ? c : "funktion";

/** Wie ein Konto in der Liste heißt: ein Funktionskonto nach seiner Art. */
const accountLabel = (account: AccountSummary) =>
  account.role === "funktion" && isDeviceKind(account.deviceKind)
    ? `Gerät · ${deviceKindLabel(account.deviceKind)}`
    : ROLE_LABELS[account.role];

/** Alte Rollen (Migration 092): nur an deaktivierten Konten, umwandeln oder löschen. */
const isLegacyRole = (role: AccountRole) =>
  role === "mitarbeit" || role === "einsatzleiter_mobil";

/** Funktionskonten melden sich nur per Passkey an, ohne Passwort. */
const passkeyOnly = (role: AccountRole) => role === "funktion";

const berlinTime = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    timeStyle: "short",
  }).format(new Date(iso));

/** Passwort-, 2FA- und Rollen-Rücksetzung löschen die Passkeys des Kontos. */
const passkeysRemoved = (account: AccountSummary) =>
  `Die Passkeys von ${account.username} werden entfernt.`;

const roleOptions = (current?: AccountRole) =>
  (current && !(SELECTABLE_ROLES as AccountRole[]).includes(current)
    ? [...SELECTABLE_ROLES, current]
    : SELECTABLE_ROLES
  ).map((role) => ({ value: role, label: ROLE_LABELS[role] }));

export function UserAdminPanel({
  accounts,
  onCreate,
  onSetRole,
  onResetPassword,
  onSetActive,
  onDelete,
  onUnlock,
  onResetTwoFactor,
  onRemovePasskey,
  onCreateSetupLink,
  onRevokeSetupLink,
  onSetEmail,
  currentUserId,
  convert,
}: UserAdminPanelProps) {
  const [converting, setConverting] = useState<AccountSummary | null>(null);
  const oldRoles = accounts.filter((a) => isLegacyRole(a.role)).length;
  const [error, setError] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [creating, setCreating] = useState<Creatable>("fuehrung");
  const role = roleOf(creating);
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [resetValue, setResetValue] = useState("");
  const [emailingId, setEmailingId] = useState<string | null>(null);
  const [emailValue, setEmailValue] = useState("");
  // Bleibt nach dem Schließen gesetzt, damit der Name beim Ausblenden
  // stehen bleibt.
  const [deactivateTarget, setDeactivateTarget] =
    useState<AccountSummary | null>(null);
  const [deactivateAsked, setDeactivateAsked] = useState(false);
  // Ebenso beim Löschen.
  const [deleteTarget, setDeleteTarget] = useState<AccountSummary | null>(null);
  const [deleteAsked, setDeleteAsked] = useState(false);
  // Wie beim Deaktivieren bleibt die Anfrage nach dem Schließen gesetzt.
  const [roleChange, setRoleChange] = useState<{
    account: AccountSummary;
    role: Role;
  } | null>(null);
  const [roleChangeAsked, setRoleChangeAsked] = useState(false);
  const [resetTarget, setResetTarget] = useState<AccountSummary | null>(null);
  const [resetAsked, setResetAsked] = useState(false);
  const [pending, setPending] = useState(false);
  // Nur die ID: Nach dem Entfernen kommt die Liste frisch vom Server.
  const [passkeysOf, setPasskeysOf] = useState<string | null>(null);
  const passkeyAccount = accounts.find((a) => a.id === passkeysOf) ?? null;
  const [setupLink, setSetupLink] = useState<{
    username: string;
    device: boolean;
    token: string;
    expiresAt: string;
  } | null>(null);
  // Wie beim Deaktivieren bleibt das Konto nach dem Schließen gesetzt.
  const [setupLinkTarget, setSetupLinkTarget] = useState<AccountSummary | null>(
    null,
  );
  const [setupLinkAsked, setSetupLinkAsked] = useState(false);

  const run = async <T extends ActionResult>(
    action: Promise<T>,
  ): Promise<T> => {
    setPending(true);
    try {
      const result = await action;
      setError(result.error ?? null);
      return result;
    } finally {
      setPending(false);
    }
  };

  const createSetupLink = async (account: AccountSummary) => {
    const result = await run(onCreateSetupLink(account.id));
    if (result.token && result.expiresAt) {
      setSetupLink({
        username: account.username,
        device: account.role === "funktion",
        token: result.token,
        expiresAt: result.expiresAt,
      });
    }
    return result;
  };

  const create = async () => {
    const result = await run(
      role === "funktion"
        ? onCreate(username, "", role, creating as DeviceKind)
        : onCreate(username, password, role),
    );
    if (!result.error) {
      setUsername("");
      setPassword("");
      setCreating("fuehrung");
    }
  };

  const submitEmail = async (id: string) => {
    const result = await run(onSetEmail(id, emailValue));
    if (!result.error) setEmailingId(null);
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

      {convert && oldRoles > 0 && (
        <Alert color="blue" title="Alte Rollen">
          {oldRoles === 1
            ? "Ein Konto hat noch"
            : `${oldRoles} Konten haben noch`}{" "}
          eine alte Rolle (Mitarbeit oder Einsatzleiter mobil) und ist deshalb
          deaktiviert. „In Helfer umwandeln“ ergänzt Namen und Gliederung; unter
          „Helfer“ aktivierst du das Konto dann wieder, die Rechte kommen aus
          der Einteilung. Feste Führungskräfte stellst du stattdessen auf
          Führung, nicht mehr gebrauchte Konten löschst du.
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
          <NativeSelect
            label="Rolle"
            data={CREATABLE}
            value={creating}
            onChange={(e) => setCreating(e.currentTarget.value as Creatable)}
            description="Helfer legst du unter „Helfer“ an; Rechte bekommen sie aus der Einteilung."
          />
          {passkeyOnly(role) ? (
            <Text size="sm" c="dimmed">
              {DEVICE_HINTS[creating as DeviceKind]}
            </Text>
          ) : (
            <PasswordInput
              label="Start-Passwort"
              description="12 Zeichen bis 72 Byte, nicht der Nutzername."
              value={password}
              onChange={(e) => setPassword(e.currentTarget.value)}
              required
            />
          )}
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
                  {accountLabel(account)}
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
                {account.role === "admin" &&
                  account.active &&
                  account.passkeys.length === 0 && (
                    <Badge color="gray" variant="light">
                      ohne Passkey
                    </Badge>
                  )}
                {account.setupLinkUntil && (
                  <Badge color="blue" variant="light">
                    Link offen bis {berlinTime(account.setupLinkUntil)}
                  </Badge>
                )}
                {account.lockedUntil && (
                  <Badge color="orange" variant="light">
                    gesperrt bis {berlinTime(account.lockedUntil)}
                  </Badge>
                )}
              </Group>
              <Group gap="xs">
                {/* Helfer wechseln ihre Rolle nicht hier (Seite „Helfer“). */}
                {account.id !== currentUserId &&
                  account.role !== "helfer" &&
                  account.role !== "funktion" && (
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
                  )}
                {convert && isLegacyRole(account.role) && (
                  <Button
                    size="xs"
                    variant="light"
                    disabled={pending}
                    onClick={() => {
                      setError(null);
                      setConverting(account);
                    }}
                  >
                    In Helfer umwandeln
                  </Button>
                )}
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
                {account.passkeys.length > 0 && (
                  <Button
                    size="xs"
                    variant="light"
                    disabled={pending}
                    onClick={() => {
                      setError(null);
                      setPasskeysOf(account.id);
                    }}
                  >
                    Passkeys ({account.passkeys.length})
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
                {account.setupLinkUntil && (
                  <Button
                    size="xs"
                    variant="light"
                    color="red"
                    disabled={pending}
                    onClick={() => run(onRevokeSetupLink(account.id))}
                  >
                    Link widerrufen
                  </Button>
                )}
                {(account.role === "admin" || account.role === "fuehrung") && (
                  <Button
                    size="xs"
                    variant="light"
                    disabled={pending}
                    onClick={() => {
                      setError(null);
                      setEmailingId(account.id);
                      setEmailValue(account.email ?? "");
                    }}
                  >
                    E-Mail
                  </Button>
                )}
                {passkeyOnly(account.role)
                  ? account.active && (
                      <Button
                        size="xs"
                        variant="light"
                        disabled={pending}
                        onClick={() => {
                          setError(null);
                          if (account.passkeys.length === 0) {
                            createSetupLink(account);
                            return;
                          }
                          setSetupLinkTarget(account);
                          setSetupLinkAsked(true);
                        }}
                      >
                        Einrichtungslink
                      </Button>
                    )
                  : account.id !== currentUserId &&
                    !isLegacyRole(account.role) && (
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
                    )}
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
                ) : isLegacyRole(account.role) ? null : (
                  <Button
                    size="xs"
                    variant="light"
                    disabled={pending}
                    onClick={() => run(onSetActive(account.id, true))}
                  >
                    Reaktivieren
                  </Button>
                )}
                {account.id !== currentUserId && !account.active && (
                  <Button
                    size="xs"
                    variant="light"
                    color="red"
                    disabled={pending}
                    onClick={() => {
                      setError(null);
                      setDeleteTarget(account);
                      setDeleteAsked(true);
                    }}
                  >
                    Löschen
                  </Button>
                )}
              </Group>
            </Group>
            {account.email && (
              <Text size="sm" c="dimmed" style={{ overflowWrap: "anywhere" }}>
                {account.email}
              </Text>
            )}
            {emailingId === account.id && (
              <Group mt="xs" gap="xs">
                <TextInput
                  aria-label={`E-Mail-Adresse von ${account.username}`}
                  type="email"
                  value={emailValue}
                  onChange={(e) => setEmailValue(e.currentTarget.value)}
                />
                <Button
                  size="xs"
                  disabled={pending}
                  onClick={() => submitEmail(account.id)}
                >
                  Speichern
                </Button>
              </Group>
            )}
            {resettingId === account.id && (
              <Group mt="xs" gap="xs">
                {account.passkeys.length > 0 && (
                  <Text size="sm" w="100%">
                    {passkeysRemoved(account)}
                  </Text>
                )}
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
            {passkeyOnly(roleChange.role) && (
              <Text style={{ overflowWrap: "anywhere" }}>
                Danach meldet sich {roleChange.account.username} nur noch per
                Passkey an; das Passwort gilt nicht mehr. Den ersten Passkey
                legt ein Einrichtungslink an.
              </Text>
            )}
            {passkeyOnly(roleChange.account.role) && (
              <Text style={{ overflowWrap: "anywhere" }}>
                {roleChange.account.username} hat kein bekanntes Passwort:
                danach „Passwort zurücksetzen“.
              </Text>
            )}
            {roleChange.account.passkeys.length > 0 && (
              <Text style={{ overflowWrap: "anywhere" }}>
                {passkeysRemoved(roleChange.account)}
              </Text>
            )}
          </Stack>
        )}
      </ConfirmationModal>

      <AccountPasskeysModal
        account={passkeyAccount}
        onRemove={(passkeyId) =>
          passkeysOf
            ? onRemovePasskey(passkeysOf, passkeyId)
            : Promise.resolve({})
        }
        onClose={() => setPasskeysOf(null)}
      />

      <ConfirmationModal
        opened={setupLinkAsked}
        onClose={() => setSetupLinkAsked(false)}
        title="Neuer Einrichtungslink"
        confirmLabel="Link erzeugen"
        onConfirm={async () =>
          setupLinkTarget ? createSetupLink(setupLinkTarget) : {}
        }
      >
        {setupLinkTarget && (
          <Text style={{ overflowWrap: "anywhere" }}>
            {passkeysRemoved(setupLinkTarget)} Alle Sitzungen von{" "}
            {setupLinkTarget.username} enden; angemeldet wird danach nur, wer
            den neuen Link einlöst.
          </Text>
        )}
      </ConfirmationModal>

      <SetupLinkModal
        username={setupLink?.username ?? ""}
        device={setupLink?.device}
        link={setupLink}
        onClose={() => setSetupLink(null)}
      />

      <ConfirmationModal
        opened={resetAsked}
        onClose={() => setResetAsked(false)}
        title="Zwei-Faktor-Anmeldung zurücksetzen"
        confirmLabel="Zurücksetzen"
        onConfirm={async () =>
          resetTarget ? onResetTwoFactor(resetTarget.id) : {}
        }
      >
        <Stack gap="xs">
          <Text style={{ overflowWrap: "anywhere" }}>
            TOTP und Wiederherstellungscodes von{" "}
            <strong>{resetTarget?.username}</strong> werden gelöscht, alle
            Sitzungen enden. Ist der zweite Faktor Pflicht, wird er bei der
            nächsten Anmeldung neu eingerichtet.
          </Text>
          {resetTarget && resetTarget.passkeys.length > 0 && (
            <Text style={{ overflowWrap: "anywhere" }}>
              {passkeysRemoved(resetTarget)}
            </Text>
          )}
        </Stack>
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

      <ConfirmationModal
        opened={deleteAsked}
        onClose={() => setDeleteAsked(false)}
        title="Konto löschen"
        confirmLabel="Endgültig löschen"
        onConfirm={async () => (deleteTarget ? onDelete(deleteTarget.id) : {})}
      >
        <Text style={{ overflowWrap: "anywhere" }}>
          Das Konto <strong>{deleteTarget?.username}</strong> wird mit Passwort,
          Passkeys und zweitem Faktor gelöscht. Im ETB und in den Protokollen
          bleibt der Name stehen; für neue Konten ist er danach gesperrt. Das
          lässt sich nicht rückgängig machen.
        </Text>
      </ConfirmationModal>
      {convert && (
        <ConvertToHelferModal
          account={
            converting && {
              id: converting.id,
              username: converting.username,
            }
          }
          units={convert.units}
          onConvert={convert.onConvert}
          onClose={() => setConverting(null)}
        />
      )}
    </Stack>
  );
}
