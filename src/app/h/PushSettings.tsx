"use client";

import { Alert, Badge, Button, Card, Group, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import type { ActionResult } from "@/app/action-result";

/** Der Service Worker nur für Benachrichtigungen (`public/h/push-sw.js`). */
export const PUSH_WORKER_URL = "/h/push-sw.js";
export const PUSH_WORKER_SCOPE = "/h/";

/** Was der Browser kann, wie die Seite es sieht. */
export type PushSupport =
  /** Benachrichtigungen gehen. */
  | "ok"
  /** iPhone/iPad in Safari: erst als Web-App vom Home-Bildschirm. */
  | "ios-browser"
  /** Dieser Browser kann es nicht. */
  | "unsupported";

/** Was die Seite im Browser braucht; für Tests ersetzbar. */
export interface PushBrowser {
  support(): PushSupport;
  /** „Mein Dienst“ läuft als Web-App vom Home-Bildschirm. */
  standalone(): boolean;
  permission(): NotificationPermission;
  /** Das Abo dieses Geräts, falls es eines gibt. */
  current(): Promise<PushSubscriptionJSON | null>;
  /** Fragt um Erlaubnis und meldet das Gerät beim Push-Dienst an; `null`, wenn abgelehnt. */
  subscribe(publicKey: string): Promise<PushSubscriptionJSON | null>;
  /** Meldet das Gerät ab; die Adresse, die es hatte. */
  unsubscribe(): Promise<string | null>;
}

export interface PushSettingsProps {
  publicKey: string;
  enable: (subscription: unknown) => Promise<ActionResult>;
  disable: (endpoint: unknown) => Promise<ActionResult>;
  test: (endpoint: unknown) => Promise<ActionResult & { message?: string }>;
  /** Für Tests: ersetzt den echten Browser. */
  browser?: PushBrowser;
}

type State = "prüfen" | "unsupported" | "ios-browser" | "denied" | "aus" | "an";

/**
 * „Benachrichtigungen“ auf „Mein Dienst“ (Spezifikation 24, Etappe 4): je
 * Gerät freiwillig ein- und ausschalten, mit Test. Steht immer dabei, dass
 * sie keine Alarmierung ersetzen. Ist das Gerät schon angemeldet, gleicht
 * die Seite das beim Öffnen still mit dem Server ab (etwa nach einem
 * Wechsel der Person auf demselben Handy).
 */
export function PushSettings(props: PushSettingsProps) {
  const [browser] = useState(() => props.browser ?? realBrowser());
  const [state, setState] = useState<State>("prüfen");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Erst im Browser bekannt; bis dahin kein Hinweis, damit der Server rendern kann.
  const [standalone, setStandalone] = useState(true);
  const { enable } = props;

  useEffect(() => {
    let cancelled = false;
    setStandalone(browser.standalone());
    (async () => {
      const support = browser.support();
      if (support !== "ok") return setState(support);
      if (browser.permission() === "denied") return setState("denied");
      const current =
        browser.permission() === "granted" ? await browser.current() : null;
      if (cancelled) return;
      if (!current?.endpoint) return setState("aus");
      const result = await enable(current);
      if (cancelled) return;
      if (result.error) {
        setError(result.error);
        return setState("aus");
      }
      setEndpoint(current.endpoint);
      setState("an");
    })().catch(() => {
      if (!cancelled) setState("aus");
    });
    return () => {
      cancelled = true;
    };
  }, [browser, enable]);

  async function run(step: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await step();
    } catch {
      setError(
        "Das hat nicht geklappt. Bitte die Seite neu laden und noch einmal versuchen.",
      );
    } finally {
      setBusy(false);
    }
  }

  const switchOn = () =>
    run(async () => {
      const subscription = await browser.subscribe(props.publicKey);
      if (!subscription?.endpoint) {
        setState(browser.permission() === "denied" ? "denied" : "aus");
        return;
      }
      const result = await props.enable(subscription);
      if (result.error) {
        await browser.unsubscribe();
        setError(result.error);
        return;
      }
      setEndpoint(subscription.endpoint);
      setState("an");
      const sent = await props.test(subscription.endpoint);
      setNotice(sent.message ?? null);
      if (sent.error) setError(sent.error);
    });

  const switchOff = () =>
    run(async () => {
      const gone = (await browser.unsubscribe()) ?? endpoint;
      if (gone) await props.disable(gone);
      setEndpoint(null);
      setState("aus");
    });

  const sendTest = () =>
    run(async () => {
      const result = await props.test(endpoint);
      if (result.error) setError(result.error);
      else setNotice(result.message ?? null);
    });

  return (
    <Card withBorder>
      <Stack gap="sm">
        <Group justify="space-between" wrap="nowrap">
          <Text fw={700}>Benachrichtigungen</Text>
          {state === "an" && (
            <Badge color="green" variant="light">
              An auf diesem Gerät
            </Badge>
          )}
          {state === "aus" && (
            <Badge color="gray" variant="light">
              Aus
            </Badge>
          )}
        </Group>
        <Text size="sm">
          Eine kurze Nachricht aufs Handy, wenn dein Fahrzeug alarmiert wird,
          sich deine Einteilung ändert oder deiner UHS ein Patient angekündigt
          wird.
        </Text>
        <Alert color="yellow" p="xs" role="note">
          <Text size="sm" fw={700}>
            Ersetzt keine Alarmierung. Zustellung nicht garantiert.
          </Text>
        </Alert>
        {state === "aus" && (
          <Button onClick={switchOn} loading={busy} size="md" fullWidth>
            Benachrichtigungen erlauben
          </Button>
        )}
        {state === "an" && (
          <Group grow>
            <Button onClick={sendTest} loading={busy} variant="light">
              Test senden
            </Button>
            <Button
              onClick={switchOff}
              disabled={busy}
              variant="default"
              color="gray"
            >
              Ausschalten
            </Button>
          </Group>
        )}
        {state === "denied" && (
          <Text size="sm" c="red">
            Dein Browser blockiert Benachrichtigungen für diese Seite. Erlaube
            sie in den Website-Einstellungen (Schloss neben der Adresse) und
            lade die Seite dann neu.
          </Text>
        )}
        {state === "ios-browser" && (
          <Text size="sm">
            Auf dem iPhone kommen Benachrichtigungen nur in der App vom
            Home-Bildschirm an: In Safari auf <b>Teilen</b> tippen,{" "}
            <b>Zum Home-Bildschirm</b> wählen, dann <b>Einsatz Helfer</b> dort
            öffnen und hier einschalten.
          </Text>
        )}
        {state === "unsupported" && (
          <Text size="sm" c="dimmed">
            Dieser Browser kann keine Benachrichtigungen empfangen.
          </Text>
        )}
        {notice && (
          <Text size="sm" c="green" role="status">
            {notice}
          </Text>
        )}
        {error && (
          <Text size="sm" c="red" role="alert">
            {error}
          </Text>
        )}
        {state === "an" && (
          <Text size="xs" c="dimmed">
            Abmelden schaltet sie auf diesem Gerät auch aus.
          </Text>
        )}
        {state !== "ios-browser" && !standalone && <InstallHint />}
      </Stack>
    </Card>
  );
}

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
}

/**
 * Hinweis „Zum Home-Bildschirm hinzufügen“: Wo der Browser es anbietet
 * (Android, Chrome, Edge), mit einem Knopf, sonst als Tipp.
 */
function InstallHint() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  useEffect(() => {
    const keep = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", keep);
    return () => window.removeEventListener("beforeinstallprompt", keep);
  }, []);
  if (prompt) {
    return (
      <Button
        variant="subtle"
        size="compact-sm"
        onClick={() => {
          void prompt.prompt();
          setPrompt(null);
        }}
      >
        Zum Startbildschirm hinzufügen
      </Button>
    );
  }
  return (
    <Text size="xs" c="dimmed">
      Tipp: Über das Browsermenü „Zum Startbildschirm hinzufügen“, dann öffnet
      sich „Mein Dienst“ wie eine App.
    </Text>
  );
}

const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Wandelt den öffentlichen VAPID-Schlüssel (base64url) für `subscribe` um. */
export function applicationServerKey(
  publicKey: string,
): Uint8Array<ArrayBuffer> {
  const base64 = publicKey.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Wartet, bis der neu angemeldete Service Worker aktiv ist. */
async function activeRegistration(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register(PUSH_WORKER_URL, {
    scope: PUSH_WORKER_SCOPE,
    updateViaCache: "none",
  });
  const worker = registration.installing ?? registration.waiting;
  if (!registration.active && worker) {
    await new Promise<void>((resolve) => {
      worker.addEventListener("statechange", () => {
        if (worker.state === "activated") resolve();
      });
    });
  }
  return registration;
}

function realBrowser(): PushBrowser {
  const existing = () =>
    navigator.serviceWorker.getRegistration(PUSH_WORKER_SCOPE);
  return {
    support() {
      const capable =
        "serviceWorker" in navigator &&
        "PushManager" in window &&
        "Notification" in window;
      if (capable) return "ok";
      return isIos() && !isStandalone() ? "ios-browser" : "unsupported";
    },
    standalone: isStandalone,
    permission: () => Notification.permission,
    async current() {
      const subscription = await (
        await existing()
      )?.pushManager.getSubscription();
      return subscription?.toJSON() ?? null;
    },
    async subscribe(publicKey) {
      // Zuerst fragen, solange der Tipp auf den Knopf noch frisch ist (Safari).
      if ((await Notification.requestPermission()) !== "granted") return null;
      const registration = await activeRegistration();
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey(publicKey),
      });
      return subscription.toJSON();
    },
    async unsubscribe() {
      const subscription = await (
        await existing()
      )?.pushManager.getSubscription();
      if (!subscription) return null;
      await subscription.unsubscribe();
      return subscription.endpoint;
    },
  };
}
