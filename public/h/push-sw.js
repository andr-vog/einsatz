/*
 * Service Worker nur für Benachrichtigungen der Helfer (Spezifikation 24,
 * Etappe 4), registriert für /h/ (src/app/h/PushSettings.tsx). Er zeigt eine
 * Benachrichtigung an und öffnet beim Tippen darauf „Mein Dienst“. Mehr tut
 * er nicht: kein fetch-Handler, kein Speicher, keine Offline-Seiten.
 *
 * Abmelden meldet alle Service Worker des Geräts ab und beendet damit auch
 * die Benachrichtigungen auf diesem Gerät.
 */

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" ? data.title : "Einsatz";
  const url =
    typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/h";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      tag: typeof data.tag === "string" ? data.tag : undefined,
      renotify: typeof data.tag === "string",
      icon: "/h/icon-192.png",
      lang: "de",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(
    (event.notification.data && event.notification.data.url) || "/h",
    self.location.origin,
  );
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      // Ein offenes Fenster mit „Mein Dienst“ holt er nach vorn; dieser
      // Service Worker steuert keine Seite und kann keine umleiten.
      for (const client of windows) {
        const open = new URL(client.url);
        if (
          open.origin === url.origin &&
          open.pathname === url.pathname &&
          "focus" in client
        ) {
          await client.focus();
          return;
        }
      }
      await self.clients.openWindow(url.href);
    })(),
  );
});
