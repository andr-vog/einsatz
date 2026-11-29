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
import { type ReactNode, useActionState } from "react";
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
  /** Bei der Anmeldung: meldet nach dem Notieren an, statt nur zu verlinken. */
  onContinue?: () => Promise<void>;
  /** Auf derselben Seite: was nach dem Notieren geschieht, statt eines Links. */
  onDone?: () => void;
  /**
   * In einem Bereich mit eigenem Rahmen und eigener Überschrift (Kontoseite):
   * ohne Karte und ohne Überschrift „Zwei-Faktor-Anmeldung einrichten“.
   */
  embedded?: boolean;
}

/** Eine eigene Karte, oder eingebettet nur der Inhalt. */
function Frame({
  embedded,
  children,
  ...props
}: {
  embedded?: boolean;
  children: ReactNode;
  component?: "form";
  action?: (formData: FormData) => void;
}) {
  return embedded ? (
    <Box {...props}>{children}</Box>
  ) : (
    <Paper withBorder shadow="sm" p="lg" maw={420} mx="auto" mt="xl" {...props}>
      {children}
    </Paper>
  );
}

/** Richtet TOTP ein: QR-Code scannen, Code bestätigen, Codes notieren. */
export function EnrollmentForm({
  action,
  uri,
  secret,
  next = "/rahmeneinsaetze",
  intro = "Für dieses Konto ist ein zweiter Faktor Pflicht.",
  onContinue,
  onDone,
  embedded,
}: EnrollmentFormProps) {
  const [state, formAction, pending] = useActionState(action, {});

  if (state.recoveryCodes) {
    return (
      <RecoveryCodes
        codes={state.recoveryCodes}
        next={next}
        onContinue={onContinue}
        onDone={onDone}
        embedded={embedded}
      />
    );
  }

  return (
    <Frame component="form" action={formAction} embedded={embedded}>
      <Stack>
        {!embedded && <Title order={2}>Zwei-Faktor-Anmeldung einrichten</Title>}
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
    </Frame>
  );
}

/** Die Wiederherstellungscodes, einmalig angezeigt. */
export function RecoveryCodes({
  codes,
  next,
  onContinue,
  onDone,
  embedded,
}: {
  codes: string[];
  next: string;
  onContinue?: () => Promise<void>;
  onDone?: () => void;
  embedded?: boolean;
}) {
  return (
    <Frame embedded={embedded}>
      <Stack>
        <Title order={embedded ? 5 : 2}>Wiederherstellungscodes</Title>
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
        {onContinue ? (
          <form action={onContinue}>
            <Button type="submit" fullWidth>
              Codes notiert, weiter
            </Button>
          </form>
        ) : onDone ? (
          <Button onClick={onDone}>Codes notiert, weiter</Button>
        ) : (
          <Button component={Link} href={next}>
            Codes notiert, weiter
          </Button>
        )}
      </Stack>
    </Frame>
  );
}

/** Die Einrichtung ist bestätigt; die Codes wurden schon angezeigt. */
export function EnrollmentDone({
  onContinue,
}: {
  onContinue: () => Promise<void>;
}) {
  return (
    <Paper withBorder shadow="sm" p="lg" maw={420} mx="auto" mt="xl">
      <Stack>
        <Title order={2}>Zwei-Faktor-Anmeldung eingerichtet</Title>
        <Text size="sm">
          Die Wiederherstellungscodes wurden bereits angezeigt. Neue gibt es
          jederzeit unter „Konto“.
        </Text>
        <form action={onContinue}>
          <Button type="submit" fullWidth>
            Weiter
          </Button>
        </form>
      </Stack>
    </Paper>
  );
}
