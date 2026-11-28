"use client";

import {
  Alert,
  Anchor,
  Box,
  Button,
  Code,
  List,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import Link from "next/link";
import { useActionState } from "react";
import QRCode from "react-qr-code";

export interface EnrollmentState {
  error?: string;
  /** Die Vor-Anmeldung ist vorbei; es geht nur über die Anmeldung weiter. */
  restart?: boolean;
  /** Nach erfolgreicher Einrichtung, einmalig zum Notieren. */
  recoveryCodes?: string[];
}

export type EnrollmentAction = (
  prev: EnrollmentState,
  formData: FormData,
) => Promise<EnrollmentState>;

export interface EnrollmentFormProps {
  action: EnrollmentAction;
  /** Die otpauth-URI für den QR-Code. */
  uri: string;
  /** Das Geheimnis zum Abtippen, falls die Kamera nicht geht. */
  secret: string;
  /** Wohin es nach dem Notieren der Codes weitergeht. */
  next?: string;
  /** Der Satz vor der Anleitung; bei der Anmeldung: die Pflicht. */
  intro?: string;
}

/** Richtet TOTP ein: QR-Code scannen, Code bestätigen, Codes notieren. */
export function EnrollmentForm({
  action,
  uri,
  secret,
  next = "/operations",
  intro = "Für dieses Konto ist ein zweiter Faktor Pflicht.",
}: EnrollmentFormProps) {
  const [state, formAction, pending] = useActionState(action, {});

  if (state.recoveryCodes) {
    return <RecoveryCodes codes={state.recoveryCodes} next={next} />;
  }

  return (
    <Paper
      component="form"
      action={formAction}
      withBorder
      shadow="sm"
      p="lg"
      maw={420}
      mx="auto"
      mt="xl"
    >
      <Stack>
        <Title order={2}>Zwei-Faktor-Anmeldung einrichten</Title>
        {state.error && (
          <Alert color="red" role="alert">
            {state.error}
          </Alert>
        )}
        {state.restart ? (
          <Anchor component={Link} href="/login">
            Zur Anmeldung
          </Anchor>
        ) : (
          <>
            <Text size="sm">
              {intro} QR-Code mit einer Authenticator-App scannen (etwa Aegis,
              Google Authenticator oder Microsoft Authenticator) und den
              angezeigten Code eingeben.
            </Text>
            <Box bg="white" p="sm" w="fit-content" mx="auto">
              <QRCode
                value={uri}
                size={180}
                aria-label="QR-Code für die Authenticator-App"
              />
            </Box>
            <Text size="xs" c="dimmed">
              Ohne Kamera: diesen Schlüssel in der App eingeben
            </Text>
            <Code block data-testid="totp-secret">
              {secret}
            </Code>
            <TextInput
              name="code"
              label="Code aus der App"
              autoComplete="one-time-code"
              inputMode="numeric"
              required
            />
            <Button type="submit" loading={pending} fullWidth>
              Einrichten
            </Button>
          </>
        )}
      </Stack>
    </Paper>
  );
}

/** Die Wiederherstellungscodes, einmalig angezeigt. */
export function RecoveryCodes({
  codes,
  next,
}: {
  codes: string[];
  next: string;
}) {
  return (
    <Paper withBorder shadow="sm" p="lg" maw={420} mx="auto" mt="xl">
      <Stack>
        <Title order={2}>Wiederherstellungscodes</Title>
        <Alert color="yellow">
          Diese Codes jetzt notieren oder ausdrucken und sicher aufbewahren. Sie
          werden nur dieses eine Mal angezeigt. Jeder Code gilt einmal statt des
          Codes aus der App, etwa wenn das Handy verloren ist.
        </Alert>
        <SimpleGrid cols={2} spacing="xs" data-testid="recovery-codes">
          {codes.map((code) => (
            <Code key={code} ta="center">
              {code}
            </Code>
          ))}
        </SimpleGrid>
        <List size="sm" c="dimmed">
          <List.Item>Neue Codes gibt es jederzeit unter „Konto“.</List.Item>
        </List>
        <Button component={Link} href={next}>
          Codes notiert, weiter
        </Button>
      </Stack>
    </Paper>
  );
}
