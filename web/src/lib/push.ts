"use client";
// Client side of reminder notifications + "install the app" helpers.
// - In a browser / home-screen web app: Web Push.
// - Inside the WorkPing Android app: Firebase push through the app (built-in alarm sound), turned on by itself.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "./http";

export type PushState =
  | "loading"
  | "unsupported" // this browser can't do it
  | "ios-install" // iPhone: works only after "Add to Home Screen"
  | "not-configured" // server has no VAPID keys yet
  | "denied" // the person blocked notifications
  | "off"
  | "on";

export function isIOS() {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isMobile() {
  if (typeof navigator === "undefined") return false;
  return isIOS() || /Android|Mobi/i.test(navigator.userAgent);
}

/** True inside the WorkPing Android app (not a browser). */
export function isNativeApp() {
  if (typeof window === "undefined") return false;
  const cap = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return !!cap?.isNativePlatform?.();
}

/** True when WorkPing runs as an installed app (home-screen icon or the Android app), not in a normal browser tab. */
export function isInstalledApp() {
  if (typeof window === "undefined") return false;
  return isNativeApp() || window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function keyToBytes(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration() {
  return navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(() => navigator.serviceWorker.ready);
}

async function save(sub: PushSubscription) {
  const r = await apiFetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sub.toJSON()),
  });
  return r.ok;
}

/* ---------- Android app (Firebase) ---------- */

const TOKEN_KEY = "wp-app-push-token";

// Ask the app for this phone's Firebase device token.
async function appToken(): Promise<string> {
  const { PushNotifications } = await import("@capacitor/push-notifications");
  return new Promise<string>((resolve, reject) => {
    let done = false;
    const handles: { remove: () => Promise<void> }[] = [];
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      handles.forEach((h) => void h.remove());
      fn();
    };
    const timer = setTimeout(() => finish(() => reject(new Error("timeout"))), 20000);
    Promise.all([
      PushNotifications.addListener("registration", (t) => finish(() => resolve(t.value))),
      PushNotifications.addListener("registrationError", (e) => finish(() => reject(new Error(String(e.error))))),
    ])
      .then((h) => {
        handles.push(...h);
        if (done) h.forEach((x) => void x.remove());
        return PushNotifications.register();
      })
      .catch((e) => finish(() => reject(e)));
  });
}

/** Turn on reminders in the Android app: ask permission (once), get the device token, save it. */
async function appEnable(ask: boolean): Promise<PushState> {
  const { PushNotifications } = await import("@capacitor/push-notifications");
  let perm = (await PushNotifications.checkPermissions()).receive;
  if (perm !== "granted" && perm !== "denied" && ask) perm = (await PushNotifications.requestPermissions()).receive;
  if (perm === "denied") return "denied";
  if (perm !== "granted") return "off";
  const token = await appToken();
  const r = await apiFetch("/api/push/app", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
  if (!r.ok) throw new Error("save failed");
  localStorage.setItem(TOKEN_KEY, token);
  const data = await r.json().catch(() => ({}));
  return data.serverReady === false ? "not-configured" : "on";
}

async function appDisable() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    await apiFetch("/api/push/app", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
    localStorage.removeItem(TOKEN_KEY);
  }
  const { PushNotifications } = await import("@capacitor/push-notifications");
  await PushNotifications.unregister().catch(() => {});
}

/** Sent on window when a reminder arrives while the Android app is open: detail = { url, title }. */
export const APP_REMINDER_EVENT = "workping-app-reminder";

/**
 * In the Android app: a reminder that arrives while WorkPing is open plays the WorkPing alarm here
 * (Android itself only plays it when the app is closed), and tapping a reminder opens its report.
 * Call once per page load.
 */
export async function listenForAppReminderTaps() {
  if (!isNativeApp()) return;
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const { playAlarmUntilTouched } = await import("./alarm");
  await PushNotifications.addListener("pushNotificationReceived", (n) => {
    playAlarmUntilTouched();
    const data = (n.data ?? {}) as { url?: string };
    window.dispatchEvent(new CustomEvent(APP_REMINDER_EVENT, { detail: { url: data.url || "/", title: n.title || "" } }));
  });
  await PushNotifications.addListener("pushNotificationActionPerformed", (a) => {
    const url = (a.notification?.data as { url?: string } | undefined)?.url;
    if (url && url.startsWith("/")) window.location.href = url;
  });
}

/* ---------- Web Push + Android app ---------- */

export function usePushStatus() {
  const [state, setState] = useState<PushState>("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    if (isNativeApp()) {
      // The Android app: turn reminders on by itself (asks "Allow notifications?" only the first time).
      try {
        return setState(await appEnable(true));
      } catch {
        return setState("off");
      }
    }
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      return setState(isIOS() && !isInstalledApp() ? "ios-install" : "unsupported");
    }
    if (isIOS() && !isInstalledApp()) return setState("ios-install");
    const key = await apiFetch("/api/push/key");
    if (!key.ok) return setState("not-configured");
    if (Notification.permission === "denied") return setState("denied");
    try {
      const reg = await registration();
      const sub = await reg.pushManager.getSubscription();
      if (sub && Notification.permission === "granted") {
        await save(sub); // keep the server in sync (e.g. after logging in as someone else)
        return setState("on");
      }
    } catch {
      /* ignore – shown as off */
    }
    setState("off");
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const enable = useCallback(async () => {
    setBusy(true);
    setMessage("");
    if (isNativeApp()) {
      try {
        const st = await appEnable(true);
        setState(st);
        if (st === "on") setMessage("Reminders are on for this phone ✓");
      } catch {
        setMessage("Could not turn on reminders. Check your internet and try again.");
      } finally {
        setBusy(false);
      }
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const key = await apiFetch("/api/push/key");
      if (!key.ok) return setState("not-configured");
      const { publicKey } = await key.json();
      const reg = await registration();
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) }));
      if (!(await save(sub))) throw new Error("save failed");
      setState("on");
      setMessage("Reminders are on for this device ✓");
    } catch {
      setMessage("Could not turn on reminders on this device. Please try again.");
    } finally {
      setBusy(false);
    }
  }, []);

  const disable = useCallback(async () => {
    setBusy(true);
    setMessage("");
    try {
      if (isNativeApp()) {
        await appDisable();
        setState("off");
        return;
      }
      const reg = await registration();
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await apiFetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setState("off");
    } finally {
      setBusy(false);
    }
  }, []);

  const test = useCallback(async () => {
    setBusy(true);
    setMessage("");
    const r = await apiFetch("/api/push/test", { method: "POST" });
    const data = await r.json().catch(() => ({}));
    setMessage(
      r.ok
        ? `Test reminder sent to: ${(data.devices as string[] | undefined)?.join(", ") || "this device"}. It should ring in a few seconds.`
        : data.error || "Could not send a test reminder."
    );
    setBusy(false);
  }, []);

  return { state, busy, message, enable, disable, test };
}

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** Android/Chrome "Install app" button support. iPhone has no button – it needs Share → Add to Home Screen. */
export function useInstallPrompt() {
  const [event, setEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    setInstalled(isInstalledApp());
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setEvent(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!event) return;
    await event.prompt();
    await event.userChoice.catch(() => null);
    setEvent(null);
  }, [event]);

  return { canInstall: !!event, installed, install };
}
