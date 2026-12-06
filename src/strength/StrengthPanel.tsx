"use client";

import { Box, Button, Group, Paper, Select, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { type Dispatch, type SetStateAction, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { ErrorAlert } from "@/app/ErrorAlert";
import {
  type RoomCodeResult,
  type RoomDeviceItem,
  RoomDevicesDialog,
} from "@/staging/RoomDevicesDialog";
import type { UhsOccupancyView } from "@/uhs/uhs-section";
import { NameForm } from "./NameForm";
import { CorrectionForm, ReportForm, valuesOf } from "./ReportForms";
import { runAction } from "./run-action";
import { StationCard, TotalCard } from "./StrengthCards";
import { StationHistory, TotalHistory } from "./StrengthHistories";
import type { StationKind } from "./strength";
import {
  berlinTimeOfDay,
  latestValidReport,
  type StrengthValues,
  stationHistory,
} from "./strength";

export interface StrengthReportView extends StrengthValues {
  id: string;
  reportedAt: string;
  state: "gueltig" | "annulliert";
  number: number;
}

export interface StationView {
  id: string;
  name: string;
  /** Ohne Angabe eine allgemeine Stelle. */
  kind?: StationKind;
  /** Bei einem Bereitstellungsraum: die Adresse seiner Raumansicht. */
  roomHref?: string;
  /** Das verknüpfte Kartenzeichen, sonst null. */
  mapSymbolId?: string | null;
  /** Bei einer UHS: ihre Belegung in Zahlen (Spezifikation 22). */
  uhs?: UhsOccupancyView;
  /** Bei einer UHS: wo die Belegungstafeln stehen. */
  boardHref?: string;
  /** Bei UHS und Bereitstellungsraum: wer eingeteilt ist, je eine Zeile. */
  people?: string[];
  reports: StrengthReportView[];
}

/** Ein Kartenzeichen zur Auswahl. */
export interface StationSymbolChoice {
  id: string;
  label: string;
}

export interface StrengthPanelProps {
  stations: StationView[];
  onCreateStation: (name: string, kind: StationKind) => Promise<ActionResult>;
  onRenameStation: (id: string, name: string) => Promise<ActionResult>;
  onRecordStrengthReport: (
    stationId: string,
    values: StrengthValues,
  ) => Promise<ActionResult>;
  onReportTotalStrength: () => Promise<ActionResult>;
  onCorrectStrengthReport: (
    reportId: string,
    stationId: string,
    values: StrengthValues,
  ) => Promise<ActionResult>;
  onAnnulStrengthReport: (reportId: string) => Promise<ActionResult>;
  /** Tickender Zeitstempel für die Veraltung der Meldungen. */
  now: number;
  /**
   * In der Vorbereitung: Stellen anlegen und umbenennen, aber weder melden
   * noch die Summe zeigen; Stärkemeldungen beginnen mit „Dienst eröffnen“.
   */
  reportsLocked?: boolean;
  /** Die Kartenzeichen der Lagekarte, mit denen ein Raum verknüpft werden kann. */
  symbols?: StationSymbolChoice[];
  /**
   * Verknüpft einen Bereitstellungsraum mit einem Kartenzeichen (`null`
   * löst sie); ohne gibt es die Verknüpfung nicht.
   */
  onLinkStationSymbol?: (
    stationId: string,
    mapSymbolId: string | null,
  ) => Promise<ActionResult>;
  /** Die angemeldeten Raumgeräte aller Räume (Raumkonto). */
  roomDevices?: (RoomDeviceItem & { stationId: string })[];
  /** Nur für die Führung: QR-Code für ein Raumgerät; ohne gibt es sie nicht. */
  onCreateRoomCode?: (stationId: string) => Promise<RoomCodeResult>;
  onSignOutRoomDevices?: (stationId: string) => Promise<ActionResult>;
}

export function StrengthPanel({
  stations,
  onCreateStation,
  onRenameStation,
  onRecordStrengthReport,
  onReportTotalStrength,
  onCorrectStrengthReport,
  onAnnulStrengthReport,
  now,
  reportsLocked = false,
  symbols = [],
  onLinkStationSymbol,
  roomDevices = [],
  onCreateRoomCode,
  onSignOutRoomDevices,
}: StrengthPanelProps) {
  const [devicesOf, setDevicesOf] = useState<StationView | null>(null);
  const [creating, setCreating] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(
    null,
  );
  const [showTotalHistory, setShowTotalHistory] = useState(false);
  const [correctingReportId, setCorrectingReportId] = useState<string | null>(
    null,
  );
  const [annulTarget, setAnnulTarget] = useState<StrengthReportView | null>(
    null,
  );
  const [annulConfirmationOpen, annulConfirmation] = useDisclosure(false);
  const [error, setError] = useState<string | null>(null);
  const selectedStation = stations.find((s) => s.id === selectedStationId);
  // Nur gültige: eine annullierte Meldung lässt sich nicht mehr korrigieren.
  const correctingReport =
    selectedStation &&
    stationHistory(selectedStation.reports).find(
      (r) => r.id === correctingReportId,
    );

  const save = (action: () => Promise<ActionResult>, done: () => void) =>
    runAction(action, setError, done);

  const closeForms = () => {
    setCreating(false);
    setRenamingId(null);
    setLinkingId(null);
    setSelectedStationId(null);
    setShowTotalHistory(false);
    setCorrectingReportId(null);
    setError(null);
  };

  const openAnnulConfirmation = (report: StrengthReportView) => {
    setAnnulTarget(report);
    annulConfirmation.open();
  };

  const openReport = (stationId: string) => {
    closeForms();
    setSelectedStationId(stationId);
  };

  return (
    // Lange Wörter umbrechen statt waagerecht zu scrollen (360 px).
    <Stack style={{ overflowWrap: "break-word" }}>
      <ErrorAlert error={error} onClose={() => setError(null)} />

      {selectedStation ? (
        <>
          {correctingReport && (
            <CorrectionForm
              key={correctingReport.id}
              station={selectedStation}
              report={correctingReport}
              stations={stations}
              onCorrect={(stationId, values) =>
                save(
                  () =>
                    onCorrectStrengthReport(
                      correctingReport.id,
                      stationId,
                      values,
                    ),
                  () =>
                    closeIfStillOpen(
                      setCorrectingReportId,
                      correctingReport.id,
                    ),
                )
              }
              onCancel={() => {
                setCorrectingReportId(null);
                setError(null);
              }}
            />
          )}
          {/* Bleibt beim Korrigieren eingehängt: eine begonnene Meldung übersteht das Abbrechen. */}
          <Box display={correctingReport ? "none" : undefined}>
            <ReportForm
              key={prefillKey(latestValidReport(selectedStation.reports))}
              station={selectedStation}
              onReport={(values) =>
                save(
                  () => onRecordStrengthReport(selectedStation.id, values),
                  () =>
                    closeIfStillOpen(setSelectedStationId, selectedStation.id),
                )
              }
              onBack={closeForms}
            />
          </Box>
          <StationHistory
            station={selectedStation}
            onCorrect={(reportId) => {
              setCorrectingReportId(reportId);
              setError(null);
            }}
            onAnnul={openAnnulConfirmation}
          />
        </>
      ) : showTotalHistory ? (
        <TotalHistory stations={stations} onBack={closeForms} />
      ) : (
        <>
          {stations.length > 0 && !reportsLocked && (
            <TotalCard
              stations={stations}
              now={now}
              onReport={onReportTotalStrength}
              onShowHistory={() => {
                closeForms();
                setShowTotalHistory(true);
              }}
            />
          )}

          {stations.length === 0 && !creating && (
            <Text c="dimmed" size="sm">
              Noch keine Stelle. Stellen sind Orte mit eigener Stärke, etwa eine
              UHS oder ein Bereitstellungsraum.
            </Text>
          )}

          {stations.map((station) => (
            <Paper
              key={station.id}
              data-station
              withBorder
              p="sm"
              style={{
                cursor:
                  renamingId === station.id ||
                  linkingId === station.id ||
                  reportsLocked
                    ? undefined
                    : "pointer",
              }}
              onClick={
                renamingId === station.id ||
                linkingId === station.id ||
                reportsLocked
                  ? undefined
                  : () => openReport(station.id)
              }
            >
              {renamingId === station.id ? (
                <NameForm
                  label="Neuer Name"
                  initial={station.name}
                  submitLabel="Speichern"
                  onSubmit={(name) => onRenameStation(station.id, name)}
                  onSaved={() => closeIfStillOpen(setRenamingId, station.id)}
                  onCancel={closeForms}
                />
              ) : linkingId === station.id && onLinkStationSymbol ? (
                <SymbolLinkForm
                  station={station}
                  symbols={symbols}
                  onLink={(mapSymbolId) =>
                    save(
                      () => onLinkStationSymbol(station.id, mapSymbolId),
                      () => closeIfStillOpen(setLinkingId, station.id),
                    )
                  }
                  onCancel={closeForms}
                />
              ) : (
                <StationCard
                  station={station}
                  now={now}
                  onRename={() => {
                    closeForms();
                    setRenamingId(station.id);
                  }}
                  symbol={
                    onLinkStationSymbol &&
                    (station.kind === "bereitstellungsraum" ||
                      station.kind === "uhs")
                      ? {
                          label:
                            symbols.find((s) => s.id === station.mapSymbolId)
                              ?.label ?? null,
                          onChange: () => {
                            closeForms();
                            setLinkingId(station.id);
                          },
                        }
                      : undefined
                  }
                  devices={
                    onCreateRoomCode &&
                    onSignOutRoomDevices &&
                    station.kind === "bereitstellungsraum"
                      ? {
                          count: roomDevices.filter(
                            (d) => d.stationId === station.id,
                          ).length,
                          onManage: () => setDevicesOf(station),
                        }
                      : undefined
                  }
                />
              )}
            </Paper>
          ))}

          {creating ? (
            <Paper withBorder p="sm">
              <NameForm
                label="Name der Stelle"
                initial=""
                withKind
                submitLabel="Anlegen"
                onSubmit={onCreateStation}
                onSaved={() => setCreating(false)}
                onCancel={closeForms}
              />
            </Paper>
          ) : (
            <Button
              variant="default"
              w="fit-content"
              onClick={() => {
                closeForms();
                setCreating(true);
              }}
            >
              + Stelle
            </Button>
          )}
        </>
      )}

      {devicesOf && onCreateRoomCode && onSignOutRoomDevices && (
        <RoomDevicesDialog
          opened
          onClose={() => setDevicesOf(null)}
          roomName={devicesOf.name}
          devices={roomDevices.filter((d) => d.stationId === devicesOf.id)}
          onCreateCode={() => onCreateRoomCode(devicesOf.id)}
          onSignOutAll={() => onSignOutRoomDevices(devicesOf.id)}
        />
      )}

      {annulTarget && (
        <ConfirmationModal
          opened={annulConfirmationOpen}
          onClose={annulConfirmation.close}
          title={`${selectedStation?.name} · Meldung ${berlinTimeOfDay(annulTarget.reportedAt)} (#${annulTarget.number}) annullieren`}
          confirmLabel="Annullieren"
          onConfirm={() => onAnnulStrengthReport(annulTarget.id)}
        >
          <Text>
            Die Meldung zählt nicht mehr und bleibt durchgestrichen im
            Einsatztagebuch stehen. Das lässt sich nicht rückgängig machen.
          </Text>
        </ConfirmationModal>
      )}
    </Stack>
  );
}

/** Ändert sich, sobald eine andere Meldung oder andere Werte als letzte gültige gelten. */
function prefillKey(latest: StrengthReportView | undefined) {
  return latest ? JSON.stringify([latest.id, valuesOf(latest)]) : "";
}

/** Eine Speicherung, die spät fertig wird, schließt nur ihr eigenes Formular. */
function closeIfStillOpen(
  setOpenId: Dispatch<SetStateAction<string | null>>,
  id: string,
) {
  setOpenId((openId) => (openId === id ? null : openId));
}

/** Wählt das Kartenzeichen eines Bereitstellungsraums oder löst es. */
function SymbolLinkForm({
  station,
  symbols,
  onLink,
  onCancel,
}: {
  station: StationView;
  symbols: StationSymbolChoice[];
  onLink: (mapSymbolId: string | null) => Promise<void>;
  onCancel: () => void;
}) {
  const initial = station.mapSymbolId ?? null;
  const [chosen, setChosen] = useState<string | null>(initial);
  const [busy, setBusy] = useState(false);
  const link = async (mapSymbolId: string | null) => {
    setBusy(true);
    try {
      await onLink(mapSymbolId);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack gap="xs">
      <Text fw={600} size="sm">
        {station.name}
      </Text>
      <Select
        label="Kartenzeichen"
        placeholder={
          symbols.length > 0
            ? "Kartenzeichen wählen"
            : "Noch kein Kartenzeichen"
        }
        description={
          station.kind === "uhs"
            ? "Am Kartenzeichen stehen dann die Zahl der Patienten und die freien Plätze."
            : "Am Kartenzeichen steht dann die Zahl der Fahrzeuge im Raum."
        }
        data={symbols.map((s) => ({ value: s.id, label: s.label }))}
        value={chosen}
        onChange={setChosen}
        searchable
      />
      <Group gap="xs">
        <Button
          disabled={chosen === null || chosen === initial}
          loading={busy}
          onClick={() => link(chosen)}
        >
          Speichern
        </Button>
        {initial && (
          <Button variant="default" disabled={busy} onClick={() => link(null)}>
            Verknüpfung lösen
          </Button>
        )}
        <Button variant="subtle" onClick={onCancel}>
          Abbrechen
        </Button>
      </Group>
    </Stack>
  );
}
