// WorkPing service worker.
// - Shows report reminders sent by the server (push notifications), even when the app is closed.
// - Opens the right report when a reminder is tapped.
// - Shows a friendly page when the phone is offline.

const OFFLINE_CACHE = "workping-offline-v1";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(OFFLINE_CACHE).then((c) => c.addAll([OFFLINE_URL, "/icons/icon-192.png"])).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== OFFLINE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Pages always come fresh from the server; only when there is no internet do we show the offline page.
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE_URL)));
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "WorkPing", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "WorkPing";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "Time for your report.",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: data.tag || "workping",
      renotify: true, // ring again for the 2nd and 3rd warning
      requireInteraction: true, // stays on screen until the employee taps or dismisses it
      silent: false,
      // Websites can't play their own sound in a phone notification: the phone's notification sound plays,
      // with this longer vibration. (The full 30-second alarm rings when the WorkPing app is open.)
      vibrate: [500, 250, 500, 250, 500, 250, 800],
      data: { url: data.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => new URL(c.url).origin === self.location.origin);
      if (open) return open.navigate(url).then((c) => (c || open).focus());
      return self.clients.openWindow(url);
    })
  );
});
