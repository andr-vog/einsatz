import { Alert, Anchor, Stack, Text } from "@mantine/core";
import Link from "next/link";

/** Die Hinweise für Admins, wie sie die Startseite bekommt (Zeiten als ISO). */
export interface AdminNoticesView {
  locked: { username: string; lockedUntil: string }[];
  ownPasskeyMissing: boolean;
}

const berlinTime = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    timeStyle: "short",
  }).format(new Date(iso));

/**
 * Hinweise für Admins auf der Startseite: gesperrte Konten (die Sperre lässt
 * sich von außen auslösen, wer einen Nutzernamen kennt) und ein fehlender
 * eigener Passkey, mit dem ein Admin trotz Sperre hereinkommt.
 */
export function AdminNotices({ notices }: { notices: AdminNoticesView }) {
  const { locked, ownPasskeyMissing } = notices;
  if (locked.length === 0 && !ownPasskeyMissing) return null;
  return (
    <Stack gap="sm">
      {locked.length > 0 && (
        <Alert color="orange" title="Anmeldung gesperrt">
          <Text size="sm">
            Nach zu vielen Fehlversuchen ist die Passwort-Anmeldung gesperrt:{" "}
            {locked
              .map((a) => `${a.username} bis ${berlinTime(a.lockedUntil)}`)
              .join(", ")}
            .
          </Text>
          <Anchor component={Link} href="/admin/users" size="sm">
            Zur Nutzerverwaltung
          </Anchor>
        </Alert>
      )}
      {ownPasskeyMissing && (
        <Alert color="blue" title="Noch kein Passkey">
          <Text size="sm">
            Mit einem Passkey kommst du auch dann herein, wenn jemand deine
            Passwort-Anmeldung durch Fehlversuche gesperrt hat.
          </Text>
          <Anchor component={Link} href="/account" size="sm">
            Passkey hinzufügen
          </Anchor>
        </Alert>
      )}
    </Stack>
  );
}
