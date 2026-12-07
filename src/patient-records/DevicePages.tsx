"use client";

import {
  Alert,
  Anchor,
  Button,
  Container,
  PasswordInput,
  Select,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import Link from "next/link";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { StepUp, type StepUpProps } from "@/app/h/StepUp";
import { PATIENT_DEVICE_SIGNED_OUT } from "./device-messages";

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <Container size="xs" px="sm" py="xl">
      <Stack gap="sm">
        <Title order={1} size="h3">
          {title}
        </Title>
        <Text>{text}</Text>
      </Stack>
    </Container>
  );
}

/**
 * Eine Sitzung ohne zweiten Faktor: An Patientenprotokolle kommt sie nicht
 * (Spezifikation 20, Voraussetzung 10).
 */
export function PatientSecondFactorRequired() {
  return (
    <Notice
      title="Zweiter Faktor nötig"
      text="Patientenprotokolle sieht nur, wer sich mit zweitem Faktor angemeldet hat. Bitte abmelden und neu anmelden."
    />
  );
}

/**
 * Wie {@link PatientSecondFactorRequired}, für ein Konto, das sich ohne neue
 * Anmeldung bestätigen kann (Spezifikation 24, Schritt nach oben): die
 * Führung aus der Einteilung.
 */
export function PatientSecondFactorStepUp({
  back,
  ...props
}: StepUpProps & { back: string }) {
  return (
    <Container size="xs" px="sm" py="xl">
      <Stack gap="sm">
        <Anchor component={Link} href={back} size="sm">
          ← Zurück zur Lage
        </Anchor>
        <Title order={1} size="h3">
          Zweiter Faktor nötig
        </Title>
        <Text>
          Patientenprotokolle liest du nur mit zweitem Faktor. Bestätige dich
          einmal, du bleibst angemeldet.
        </Text>
        <StepUp {...props} />
      </Stack>
    </Container>
  );
}

/** Ein Gerät ohne (gültige) Anmeldung als UHS- oder Helfergerät. */
export function PatientSignedOut() {
  return <Notice title="Nicht angemeldet" text={PATIENT_DEVICE_SIGNED_OUT} />;
}

/** Ein Knopf, der eine Action ausführt und ihren Fehler zeigt. */
function useSubmit<A extends unknown[]>(
  action: (...args: A) => Promise<ActionResult>,
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (...args: A) => {
    setBusy(true);
    setError(null);
    try {
      const result = await action(...args);
      if (result.error) setError(result.error);
      return result;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

/**
 * Die Bildschirmsperre des UHS-Tablets (Voraussetzung 5, Spezifikation 24):
 * Wer es jetzt bedient, wählt seinen Namen und nimmt seine Tablet-PIN; unter
 * diesem Namen steht jeder Eintrag bis zur nächsten Sperre. Nach fünf
 * falschen PINs endet die Zuteilung des Tablets.
 */
export function LockScreen({
  deviceLabel,
  onUnlock,
  operators,
}: {
  deviceLabel: string;
  onUnlock: (pin: string, operator: string) => Promise<ActionResult>;
  /** Wer in die UHS eingeteilt ist und das Tablet entsperren darf. */
  operators: { userId: string; name: string; hasPin: boolean }[];
}) {
  const [pin, setPin] = useState("");
  // Ist nur eine Person in die UHS eingeteilt, ist sie gemeint.
  const [operator, setOperator] = useState(
    operators.length === 1 ? operators[0].userId : "",
  );
  const { busy, error, setError, run } = useSubmit(onUnlock);
  const chosen = operators.find((o) => o.userId === operator);
  return (
    <Container size="xs" px="sm" py="xl">
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          await run(pin, operator);
          setPin("");
        }}
      >
        <Stack gap="md">
          <Title order={1} size="h3">
            Gesperrt
          </Title>
          <Text c="dimmed">{deviceLabel}</Text>
          {operators.length === 0 ? (
            <Alert color="orange">
              In diese UHS ist niemand eingeteilt. Die Führung teilt unter
              „Einteilung“ ein; dann lässt sich das Tablet entsperren.
            </Alert>
          ) : (
            <Select
              label="Wer bedient das Tablet?"
              description="Dein Name steht an jedem Eintrag bis zur nächsten Sperre."
              placeholder="Namen wählen"
              data={operators.map((o) => ({
                value: o.userId,
                label: o.hasPin ? o.name : `${o.name} (ohne Tablet-PIN)`,
              }))}
              value={operator || null}
              onChange={(value) => setOperator(value ?? "")}
              searchable
              size="lg"
              required
            />
          )}
          {chosen && !chosen.hasPin && (
            <Text size="sm" c="orange">
              {chosen.name} hat noch keine Tablet-PIN. Sie lässt sich mit dem
              eigenen Konto unter „Konto“ setzen.
            </Text>
          )}
          <PasswordInput
            label="Deine Tablet-PIN"
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => setPin(e.currentTarget.value)}
            size="lg"
            required
          />
          <ErrorAlert error={error} onClose={() => setError(null)} />
          <Button type="submit" size="lg" loading={busy} disabled={!operator}>
            Entsperren
          </Button>
        </Stack>
      </form>
    </Container>
  );
}
