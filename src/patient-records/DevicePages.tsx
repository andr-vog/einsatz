"use client";

import {
  Alert,
  Anchor,
  Button,
  Container,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { StepUp, type StepUpProps } from "@/app/h/StepUp";
import {
  INVALID_PATIENT_CODE,
  PATIENT_DEVICE_SIGNED_OUT,
} from "./device-messages";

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

/** Ein QR-Code, der nicht (mehr) gilt. */
export function PatientCodeInvalid() {
  return <Notice title="QR-Code ungültig" text={INVALID_PATIENT_CODE} />;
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
 * Die Anmeldung eines UHS- oder Helfergeräts: Erst der Knopf löst den Code
 * ein, damit Link-Vorschauen in Messengern ihn nicht verbrauchen. Ein
 * UHS-Gerät legt eine PIN für die Bildschirmsperre fest, ein Helfer nennt
 * seinen Namen.
 */
export function PatientSignIn({
  kind,
  stationName,
  vehicleCallSign = null,
  frameOperationName,
  onSignIn,
}: {
  kind: "uhs" | "helfer";
  stationName: string | null;
  /** Helfergerät: das Fahrzeug, dem der Helfer fest zugeteilt ist. */
  vehicleCallSign?: string | null;
  frameOperationName: string;
  onSignIn: (input: {
    pin?: string;
    holderName?: string;
  }) => Promise<ActionResult>;
}) {
  const [pin, setPin] = useState("");
  const [repeat, setRepeat] = useState("");
  const [name, setName] = useState("");
  const { busy, error, setError, run } = useSubmit(onSignIn);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (kind === "uhs" && pin !== repeat) {
      setError("Die beiden PINs stimmen nicht überein.");
      return;
    }
    await run(kind === "uhs" ? { pin } : { holderName: name });
  };
  return (
    <Container size="xs" px="sm" py="xl">
      <form onSubmit={submit}>
        <Stack gap="md">
          <Title order={1} size="h3">
            {kind === "uhs"
              ? `UHS-Gerät für „${stationName}“`
              : vehicleCallSign
                ? `Helfergerät auf ${vehicleCallSign}`
                : "Helfergerät für Patientenprotokolle"}
          </Title>
          <Text>
            {kind === "uhs"
              ? `Dieses Tablet schreibt die Patientenprotokolle von ${stationName} im Einsatz „${frameOperationName}“ und sieht sonst nichts vom Einsatz. Es sperrt sich nach fünf Minuten ohne Bedienung; entsperrt wird mit PIN und Namen.`
              : `Mit diesem Smartphone schreibst du im Einsatz „${frameOperationName}“ deine eigenen Patientenprotokolle. Du siehst nur diese, bis 20 Minuten nach Übergabe oder Abschluss.${vehicleCallSign ? ` Wird ${vehicleCallSign} alarmiert, erfasst du Patienten gleich zu dessen Einsatz.` : ""}`}
          </Text>
          <Alert color="gray" variant="light">
            Auf dem Gerät wird nichts gespeichert. Der QR-Code gilt nur für ein
            Gerät.
          </Alert>
          {kind === "uhs" ? (
            <>
              <PasswordInput
                label="PIN für die Bildschirmsperre (4 bis 8 Ziffern)"
                inputMode="numeric"
                autoComplete="off"
                value={pin}
                onChange={(e) => setPin(e.currentTarget.value)}
                size="lg"
                required
              />
              <PasswordInput
                label="PIN wiederholen"
                inputMode="numeric"
                autoComplete="off"
                value={repeat}
                onChange={(e) => setRepeat(e.currentTarget.value)}
                size="lg"
                required
              />
            </>
          ) : (
            <TextInput
              label="Dein Name"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
              size="lg"
              required
            />
          )}
          <ErrorAlert error={error} onClose={() => setError(null)} />
          <Button type="submit" size="lg" loading={busy}>
            {kind === "uhs" ? "Als UHS-Gerät anmelden" : "Anmelden"}
          </Button>
        </Stack>
      </form>
    </Container>
  );
}

/**
 * Die Bildschirmsperre eines UHS-Geräts (Voraussetzung 5): PIN und der Name
 * dessen, der das Gerät jetzt bedient; unter diesem Namen steht jeder
 * Eintrag bis zur nächsten Sperre. Nach fünf falschen PINs ist das Gerät
 * abgemeldet.
 */
export function LockScreen({
  deviceLabel,
  onUnlock,
}: {
  deviceLabel: string;
  onUnlock: (pin: string, operator: string) => Promise<ActionResult>;
}) {
  const [pin, setPin] = useState("");
  const [operator, setOperator] = useState("");
  const { busy, error, setError, run } = useSubmit(onUnlock);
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
          <TextInput
            label="Wer bedient das Gerät?"
            description="Dein Name steht an jedem Eintrag bis zur nächsten Sperre."
            autoComplete="off"
            value={operator}
            onChange={(e) => setOperator(e.currentTarget.value)}
            size="lg"
            required
          />
          <PasswordInput
            label="PIN"
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => setPin(e.currentTarget.value)}
            size="lg"
            required
          />
          <ErrorAlert error={error} onClose={() => setError(null)} />
          <Button type="submit" size="lg" loading={busy}>
            Entsperren
          </Button>
        </Stack>
      </form>
    </Container>
  );
}
