import { Anchor, Container, Stack, Text, Title } from "@mantine/core";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Impressum – Lageführung",
};

export default function ImpressumPage() {
  return (
    <Container size="sm" py="lg">
      <Stack gap="lg">
        <Title order={1}>Impressum</Title>

        <Stack gap="xs">
          <Title order={2} size="h4">
            Angaben gemäß § 5 DDG
          </Title>
          <Text>
            DRK-Kreisverband Ludwigsburg e.V.
            <br />
            Monreposstr. 53
            <br />
            71634 Ludwigsburg
          </Text>
          <Text>
            Vertreten durch den Präsidenten Gerd Maisch.
            <br />
            Eingetragen im Vereinsregister beim Amtsgericht Stuttgart, VR
            200263.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            Kontakt
          </Title>
          <Text>
            Telefon: <Anchor href="tel:+4971411210">07141 121-0</Anchor>
            <br />
            E-Mail:{" "}
            <Anchor href="mailto:info@drk-ludwigsburg.de">
              info@drk-ludwigsburg.de
            </Anchor>
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            Haftung für Inhalte und Links
          </Title>
          <Text>
            Die Inhalte dieser Anwendung werden mit Sorgfalt erstellt. Für die
            Richtigkeit, Vollständigkeit und Aktualität der Inhalte kann jedoch
            keine Gewähr übernommen werden. Diese Anwendung kann Verweise auf
            externe Websites Dritter enthalten, auf deren Inhalte kein Einfluss
            besteht. Für diese fremden Inhalte ist stets der jeweilige Anbieter
            verantwortlich.
          </Text>
        </Stack>

        <Text size="sm" c="dimmed">
          Siehe auch die{" "}
          <Anchor href="/datenschutz">Datenschutzerklärung</Anchor>.
        </Text>
      </Stack>
    </Container>
  );
}
