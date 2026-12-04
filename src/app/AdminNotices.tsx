import { Alert, Anchor, Stack, Text } from "@mantine/core";
import Link from "next/link";

/** Die Hinweise für Admins, wie sie die Startseite bekommt (Zeiten als ISO). */
export interface AdminNoticesView {
  locked: { username: string; lockedUntil: string }[];
  ownPasskeyMissing: boolean;
  setupLinksUsed: { username: string; usedAt: string }[];
}

const berlinTime = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    timeStyle: "short",
  }).format(new Date(iso));

/**
 * Hinweise für Admins auf der Startseite: gesperrte Konten (die Sperre lässt
 * sich von außen auslösen, wer einen Nutzernamen kennt), kürzlich eingelöste
 * Einrichtungslinks und ein fehlender eigener Passkey, mit dem ein Admin
 * trotz Sperre hereinkommt.
 */
export function AdminNotices({ notices }: { notices: AdminNoticesView }) {
  const { locked, ownPasskeyMissing, setupLinksUsed } = notices;
  if (locked.length === 0 && !ownPasskeyMissing && setupLinksUsed.length === 0)
    return null;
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
      {setupLinksUsed.length > 0 && (
        <Alert color="blue" title="Einrichtungslink eingelöst">
          <Text size="sm">
            Über einen Einrichtungslink wurde ein Passkey angelegt:{" "}
            {setupLinksUsed
              .map((l) => `${l.username} um ${berlinTime(l.usedAt)}`)
              .join(", ")}
            . War das nicht erwartet, in der Nutzerverwaltung einen neuen Link
            erzeugen: Er entfernt den fremden Passkey.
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
