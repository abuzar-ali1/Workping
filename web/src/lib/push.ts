"use client";
// Client side of reminder notifications (Web Push) + "install the app" helpers.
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

/** True when WorkPing runs as an installed app (home-screen icon), not in a normal browser tab. */
export function isInstalledApp() {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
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

export function usePushStatus() {
  const [state, setState] = useState<PushState>("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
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
    setMessage(r.ok ? "Test reminder sent – it should appear in a few seconds." : data.error || "Could not send a test reminder.");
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
