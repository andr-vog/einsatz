"use client";

import {
  Alert,
  Button,
  Group,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import {
  type EnrollmentAction,
  EnrollmentForm,
  RecoveryCodes,
} from "../login/2fa-einrichten/EnrollmentForm";

export interface TotpCodeState {
  error?: string;
  recoveryCodes?: string[];
  disabled?: boolean;
}

export type TotpCodeAction = (
  prev: TotpCodeState,
  formData: FormData,
) => Promise<TotpCodeState>;

export interface TwoFactorPanelProps {
  enabled: boolean;
  /** Seit wann TOTP an ist (ISO-Zeit). */
  enabledAt: string | null;
  recoveryCodesLeft: number;
  /** Pflicht für dieses Konto: dann lässt es sich nicht selbst abschalten. */
  required: boolean;
  /** Beginnt die Einrichtung nach dem aktuellen Passwort. */
  onStart: (
    currentPassword: string,
  ) => Promise<ActionResult & { uri?: string; secret?: string }>;
  setupAction: EnrollmentAction;
  regenerateAction: TotpCodeAction;
  disableAction: TotpCodeAction;
}

const berlinDate = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "short",
  }).format(new Date(iso));

/** Die Zwei-Faktor-Anmeldung auf der Kontoseite. */
export function TwoFactorPanel(props: TwoFactorPanelProps) {
  return (
    <Paper withBorder p="md">
      <Stack>
        <Title order={4}>Zwei-Faktor-Anmeldung</Title>
        {props.enabled ? <Enabled {...props} /> : <NotEnabled {...props} />}
      </Stack>
    </Paper>
  );
}

function NotEnabled({ required, onStart, setupAction }: TwoFactorPanelProps) {
  const [enrollment, setEnrollment] = useState<{
    uri: string;
    secret: string;
  } | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const starting = useActionRunner();
  const router = useRouter();

  if (enrollment) {
    return (
      <EnrollmentForm
        embedded
        action={setupAction}
        uri={enrollment.uri}
        secret={enrollment.secret}
        next="/account"
        onDone={() => {
          setEnrollment(null);
          router.refresh();
        }}
        intro="Mit einem zweiten Faktor ist das Konto auch dann geschützt, wenn jemand das Passwort kennt."
      />
    );
  }
  return (
    <>
      <Text size="sm">
        Nicht eingerichtet.
        {required &&
          " Für dieses Konto ist sie Pflicht; bei der nächsten Anmeldung wird sie eingerichtet."}
      </Text>
      <Group align="flex-end" gap="xs">
        <PasswordInput
          label="Aktuelles Passwort"
          aria-label="Aktuelles Passwort zum Einrichten"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.currentTarget.value)}
        />
        <Button
          loading={starting.busy}
          onClick={() =>
            starting.run(async () => {
              const result = await onStart(currentPassword);
              if (result.uri && result.secret) {
                setCurrentPassword("");
                setEnrollment({ uri: result.uri, secret: result.secret });
              }
              return result;
            })
          }
        >
          Einrichten
        </Button>
      </Group>
      <ErrorAlert
        error={starting.error}
        onClose={() => starting.setError(null)}
      />
    </>
  );
}

function Enabled({
  enabledAt,
  recoveryCodesLeft,
  required,
  regenerateAction,
  disableAction,
}: TwoFactorPanelProps) {
  const [regenerated, regenerate, regenerating] = useActionState(
    regenerateAction,
    {},
  );
  const [disabled, disable, disabling] = useActionState(disableAction, {});
  // Die zuletzt notierten Codes; neue aus einem späteren Erzeugen erscheinen wieder.
  const [noted, setNoted] = useState<string[] | undefined>();
  const router = useRouter();

  if (regenerated.recoveryCodes && regenerated.recoveryCodes !== noted) {
    return (
      <RecoveryCodes
        embedded
        codes={regenerated.recoveryCodes}
        next="/account"
        onDone={() => {
          setNoted(regenerated.recoveryCodes);
          router.refresh();
        }}
      />
    );
  }
  if (disabled.disabled) {
    return (
      <Alert color="green">
        Die Zwei-Faktor-Anmeldung ist abgeschaltet; die anderen Sitzungen dieses
        Kontos sind beendet.
      </Alert>
    );
  }
  return (
    <>
      <Text size="sm">
        Aktiv{enabledAt ? ` seit ${berlinDate(enabledAt)}` : ""}{" "}
        (Authenticator-App). Noch {recoveryCodesLeft} Wiederherstellungscodes.
      </Text>
      {recoveryCodesLeft <= 2 && (
        <Alert color="yellow">
          Nur noch wenige Wiederherstellungscodes: Bitte neue erzeugen.
        </Alert>
      )}
      <form action={regenerate}>
        <Stack gap="xs">
          <Text fw={600} size="sm">
            Neue Wiederherstellungscodes
          </Text>
          <Text size="xs" c="dimmed">
            Ersetzt alle bisherigen Codes. Zur Bestätigung das aktuelle Passwort
            und den aktuellen Code aus der App eingeben.
          </Text>
          {regenerated.error && (
            <Alert color="red" role="alert">
              {regenerated.error}
            </Alert>
          )}
          <Group align="flex-end" gap="xs">
            <TextInput
              name="code"
              label="Code aus der App"
              aria-label="Code aus der App für neue Wiederherstellungscodes"
              autoComplete="one-time-code"
              inputMode="numeric"
              required
            />
            <PasswordInput
              name="currentPassword"
              label="Aktuelles Passwort"
              aria-label="Aktuelles Passwort für neue Wiederherstellungscodes"
              autoComplete="current-password"
              required
            />
            <Button type="submit" variant="light" loading={regenerating}>
              Neue Codes erzeugen
            </Button>
          </Group>
        </Stack>
      </form>
      {!required && (
        <form action={disable}>
          <Stack gap="xs">
            <Text fw={600} size="sm">
              Abschalten
            </Text>
            <Text size="xs" c="dimmed">
              Danach genügt wieder das Passwort; die anderen Sitzungen dieses
              Kontos enden.
            </Text>
            {disabled.error && (
              <Alert color="red" role="alert">
                {disabled.error}
              </Alert>
            )}
            <Group align="flex-end" gap="xs">
              <TextInput
                name="code"
                label="Code aus der App"
                aria-label="Code aus der App zum Abschalten"
                autoComplete="one-time-code"
                inputMode="numeric"
                required
              />
              <PasswordInput
                name="currentPassword"
                label="Aktuelles Passwort"
                aria-label="Aktuelles Passwort zum Abschalten"
                autoComplete="current-password"
                required
              />
              <Button
                type="submit"
                variant="light"
                color="red"
                loading={disabling}
              >
                Abschalten
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </>
  );
}
