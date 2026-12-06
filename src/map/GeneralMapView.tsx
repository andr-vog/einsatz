"use client";

import {
  Alert,
  Badge,
  Box,
  Button,
  Group,
  Indicator,
  Menu,
  Modal,
  Text,
  Title,
} from "@mantine/core";
import { IconChevronDown, IconHome, IconInfoCircle } from "@tabler/icons-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { IconButton } from "@/app/IconButton";
import type { RunningFrameOperation } from "@/app/StartPage";
import { startsOnLagefuehrung } from "@/app/start-choice";
import type { LocateResult } from "@/incidents/IncidentForm";
import {
  type NewSingleIncident,
  NewSingleIncidentForm,
} from "@/incidents/NewSingleIncidentForm";
import type { GeoHit } from "@/server/geocoder/geocoder";
import type { MapAdapterFactory } from "./adapter";
import type { LocationServices, What3WordsResult } from "./location-services";
import { SearchBar } from "./SearchBar";
import { SituationMap } from "./SituationMap";
import { useMapFocus } from "./useMapFocus";
import { useMapSearch } from "./useMapSearch";
import { FALLBACK_VIEW, type LatLng, type MapView } from "./view";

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
  /** „Einsatz anlegen“, nur für Admin und Führung. */
  newIncident?: {
    onCreate: (incident: NewSingleIncident) => Promise<ActionResult>;
    onLocate: (address: string) => Promise<LocateResult>;
  } | null;
  /**
   * Im Kartenfenster neben der Lageführung: ohne Wechsel in Einsätze, ohne
   * Übersicht und ohne „Einsatz anlegen“; das alles bleibt im Hauptfenster.
   */
  mapWindow?: boolean;
  factory?: MapAdapterFactory;
}

/**
 * Die Lagekarte ohne Rahmeneinsatz, die Startseite: Karte mit Kartenstilen,
 * Suche (Adressen, Koordinaten, What3Words) und Standortanzeige, aber ohne
 * Einsatzobjekte. Oben geht es in die laufenden Einsätze und zur Übersicht;
 * ist keiner eröffnet, sagt die Karte das. Admin und Führung legen hier
 * einen Einsatz an, auch an einem Punkt der Karte.
 */
export function GeneralMapView({
  running,
  organizationDefaultView,
  tileUrl,
  geocoderAttribution,
  hasAdminNotices,
  onGeocode,
  locationServices,
  newIncident: givenNewIncident = null,
  mapWindow = false,
  factory,
}: GeneralMapViewProps) {
  const router = useRouter();
  // Am PC beginnt ein neuer Tab auf der Lageführung, die Karte kommt ins
  // zweite Fenster (`start-choice.ts`).
  useEffect(() => {
    if (!mapWindow && startsOnLagefuehrung()) router.replace("/uebersicht");
  }, [mapWindow, router]);
  const newIncident = mapWindow ? null : givenNewIncident;
  // Offen ist der Dialog „Einsatz anlegen“, mit dem Punkt der Karte oder ohne.
  const [creating, setCreating] = useState<{ at?: LatLng } | null>(null);
  const noneActive = !running.some((o) => o.status === "active");
  const planned = running.filter((o) => o.status === "planned").length;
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
        <Group gap="xs" wrap="nowrap">
          <Title order={1} size="h4">
            Lagekarte
          </Title>
          {mapWindow && (
            <Text size="sm" c="dimmed">
              Kartenfenster
            </Text>
          )}
        </Group>
        {!mapWindow && (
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
        )}
      </Group>
      {noneActive && (
        <Alert
          role="status"
          color="blue"
          radius={0}
          py={6}
          icon={<IconInfoCircle size={18} />}
          style={{ flexShrink: 0 }}
        >
          <Group gap="sm" justify="space-between" wrap="wrap">
            <Text size="sm">
              Aktuell ist kein Einsatz eröffnet.
              {planned > 0 &&
                ` ${planned === 1 ? "Einer ist" : `${planned} sind`} in Vorbereitung.`}
            </Text>
            {newIncident && (
              <Button size="compact-sm" onClick={() => setCreating({})}>
                Einsatz anlegen
              </Button>
            )}
          </Group>
        </Alert>
      )}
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
          onCreateIncidentAt={
            newIncident ? (at) => setCreating({ at }) : undefined
          }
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
      {newIncident && (
        <Modal
          opened={creating !== null}
          onClose={() => setCreating(null)}
          title="Einsatz anlegen"
        >
          {creating && (
            <NewSingleIncidentForm
              onCreate={newIncident.onCreate}
              onLocate={newIncident.onLocate}
              onCancel={() => setCreating(null)}
              initialPosition={creating.at}
            />
          )}
        </Modal>
      )}
    </Box>
  );
}

/** Der Wechsel in einen laufenden oder vorbereiteten Einsatz. */
function FrameOperationSwitch({
  running,
}: {
  running: RunningFrameOperation[];
}) {
  if (running.length === 0) return null;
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
