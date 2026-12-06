"use client";

import {
  Badge,
  Box,
  Button,
  Group,
  Indicator,
  Menu,
  Text,
  Title,
} from "@mantine/core";
import { IconChevronDown, IconHome } from "@tabler/icons-react";
import Link from "next/link";
import { IconButton } from "@/app/IconButton";
import type { RunningFrameOperation } from "@/app/StartPage";
import type { GeoHit } from "@/server/geocoder/geocoder";
import type { MapAdapterFactory } from "./adapter";
import type { LocationServices, What3WordsResult } from "./location-services";
import { SearchBar } from "./SearchBar";
import { SituationMap } from "./SituationMap";
import { useMapFocus } from "./useMapFocus";
import { useMapSearch } from "./useMapSearch";
import { FALLBACK_VIEW, type MapView } from "./view";

/** Unter diesem Schlüssel merkt sich der Browser den letzten Ausschnitt. */
export const GENERAL_MAP_KEY = "lagekarte";

const HEADER_HEIGHT = 52;

export interface GeneralMapViewProps {
  /** Was gerade läuft oder vorbereitet ist und der Nutzer sehen darf. */
  running: RunningFrameOperation[];
  organizationDefaultView: MapView | null;
  tileUrl: string;
  geocoderAttribution: string;
  /** Ob in der Übersicht Hinweise für Admins warten. */
  hasAdminNotices: boolean;
  onGeocode: (query: string) => Promise<GeoHit[]>;
  /** What3Words und Rückwärtssuche; `what3words` ohne W3W_API_KEY `null`. */
  locationServices: LocationServices;
  factory?: MapAdapterFactory;
}

/**
 * Die Lagekarte ohne Rahmeneinsatz, die Startseite: Karte mit Kartenstilen,
 * Suche und Standortanzeige, aber ohne Einsatzobjekte. Oben geht es in die
 * laufenden Einsätze und zur Übersicht.
 */
export function GeneralMapView({
  running,
  organizationDefaultView,
  tileUrl,
  geocoderAttribution,
  hasAdminNotices,
  onGeocode,
  locationServices,
  factory,
}: GeneralMapViewProps) {
  const defaultView = organizationDefaultView ?? FALLBACK_VIEW;
  const { focusTarget, jumpTo, returnToDefaultView } = useMapFocus(defaultView);
  const resolveWhat3Words: ((w: string) => Promise<What3WordsResult>) | null =
    locationServices.what3words?.positionOf ?? null;
  const search = useMapSearch([], onGeocode, jumpTo, resolveWhat3Words);

  return (
    <Box h="100dvh" style={{ display: "flex", flexDirection: "column" }}>
      <Group
        component="header"
        h={HEADER_HEIGHT}
        px="sm"
        justify="space-between"
        wrap="nowrap"
        style={{
          flexShrink: 0,
          borderBottom: "1px solid var(--mantine-color-default-border)",
        }}
      >
        <Title order={1} size="h4">
          Lagekarte
        </Title>
        <Group gap="xs" wrap="nowrap">
          <FrameOperationSwitch running={running} />
          <Indicator disabled={!hasAdminNotices} color="orange" size={10}>
            <Button
              component={Link}
              href="/uebersicht"
              variant="default"
              size="xs"
              aria-label={
                hasAdminNotices ? "Übersicht (Hinweise warten)" : undefined
              }
            >
              Übersicht
            </Button>
          </Indicator>
        </Group>
      </Group>
      <Box component="main" pos="relative" style={{ flex: 1, minHeight: 0 }}>
        <SituationMap
          readOnly
          frameOperationId={GENERAL_MAP_KEY}
          frameOperationDefaultView={null}
          organizationDefaultView={organizationDefaultView}
          tileUrl={tileUrl}
          focusTarget={focusTarget}
          searchHit={search.searchHit}
          locationServices={locationServices}
          factory={factory}
        />
        <Box
          pos="absolute"
          top={8}
          left={8}
          w={{ base: "calc(100% - 16px)", sm: 340 }}
          style={{ zIndex: 1100 }}
        >
          <SearchBar
            query={search.query}
            onQueryChange={search.setQuery}
            objectResults={search.objectResults}
            addressResults={search.addressResults}
            coordinateResult={search.coordinateResult}
            what3words={search.what3words}
            attribution={geocoderAttribution}
            onChooseAddress={search.chooseAddress}
            onChooseObject={search.chooseObject}
          />
        </Box>
        <IconButton
          pos="absolute"
          bottom={104}
          right={16}
          size="xl"
          radius="xl"
          variant="default"
          label="Zum Standard-Ausschnitt zurück"
          style={{ zIndex: 500, boxShadow: "var(--mantine-shadow-md)" }}
          onClick={returnToDefaultView}
        >
          <IconHome size={22} />
        </IconButton>
      </Box>
    </Box>
  );
}

/** Der Wechsel in einen laufenden oder vorbereiteten Einsatz. */
function FrameOperationSwitch({
  running,
}: {
  running: RunningFrameOperation[];
}) {
  if (running.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        Kein Einsatz läuft
      </Text>
    );
  }
  const active = running.filter((o) => o.status === "active");
  const planned = running.filter((o) => o.status === "planned");
  return (
    <Menu position="bottom-end">
      <Menu.Target>
        <Button
          size="xs"
          color={active.length > 0 ? "red" : "gray"}
          variant={active.length > 0 ? "filled" : "default"}
          rightSection={<IconChevronDown size={14} />}
        >
          Einsätze ({running.length})
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        {active.length > 0 && <Menu.Label>Laufend</Menu.Label>}
        {active.map((o) => (
          <SwitchItem key={o.id} operation={o} />
        ))}
        {planned.length > 0 && <Menu.Label>In Vorbereitung</Menu.Label>}
        {planned.map((o) => (
          <SwitchItem key={o.id} operation={o} />
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}

function SwitchItem({ operation }: { operation: RunningFrameOperation }) {
  return (
    <Menu.Item
      component={Link}
      href={`/rahmeneinsaetze/${operation.id}`}
      rightSection={
        operation.kind === "single" ? (
          <Badge size="xs" variant="light">
            Einzeleinsatz
          </Badge>
        ) : undefined
      }
    >
      {operation.name}
    </Menu.Item>
  );
}
