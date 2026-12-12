"use client";
// The WorkPing Android app's auto-send helper: opens WhatsApp, finds the group and presses Send.
// Native side: android-app/android/app/src/main/java/com/workping/app/autosend/
import { useCallback, useEffect, useState } from "react";
import { AUTOSEND_CONFIG } from "./autosend-config";
import { isNativeApp } from "./push";

type Result = { status: "sent" | "failed"; reason?: string; id?: string; debug?: string };
type AutoSendPlugin = {
  status(): Promise<{ enabled: boolean; whatsapp: string | null; build: number }>;
  openSettings(): Promise<void>;
  openAppInfo(): Promise<void>;
  send(o: { text: string; group: string; id: string; config: typeof AUTOSEND_CONFIG }): Promise<Result>;
  lastResult(): Promise<Partial<Result>>;
};

// Kept inside an object on purpose: Capacitor's plugin object answers EVERY property, including "then",
// so returning it from an async function (or awaiting it) waits forever. Always pass { api } around instead.
let plugin: { api: AutoSendPlugin } | null = null;

/** The helper's bridge, or null in a browser / in an older app that doesn't have it yet. */
async function getPlugin(): Promise<{ api: AutoSendPlugin } | null> {
  if (plugin) return plugin;
  if (!isNativeApp()) return null;
  try {
    const { Capacitor, registerPlugin } = await import("@capacitor/core");
    if (!Capacitor.isPluginAvailable("AutoSend")) return null;
    plugin = { api: registerPlugin<AutoSendPlugin>("AutoSend") };
    return plugin;
  } catch {
    return null;
  }
}

export type AutoSendState =
  | { kind: "loading" }
  | { kind: "none" } // browser or iPhone: auto-send can't work here
  | { kind: "old-app" } // the Android app is from before auto-send
  | { kind: "error"; detail: string }
  | { kind: "no-whatsapp"; build: number }
  | { kind: "off"; build: number }
  | { kind: "on"; build: number };

/** Whether this phone can send automatically. Re-checks when the person comes back from Settings. */
export function useAutoSend() {
  const [state, setState] = useState<AutoSendState>({ kind: "loading" });

  const refresh = useCallback(async () => {
    if (!isNativeApp()) {
      // An Android app screen ("; wv)") that doesn't look like the WorkPing app: say so instead of showing nothing.
      const inAppView = /Android/i.test(navigator.userAgent) && /; wv\)/.test(navigator.userAgent);
      return setState(inAppView ? { kind: "error", detail: "this screen isn't connected to the WorkPing app. Close the app fully and open it again." } : { kind: "none" });
    }
    const p = (await getPlugin())?.api;
    if (!p) return setState({ kind: "old-app" });
    try {
      const s = await Promise.race([
        p.status(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("the app didn't answer. Close the app fully and open it again.")), 5000)),
      ]);
      setState({ kind: !s.whatsapp ? "no-whatsapp" : s.enabled ? "on" : "off", build: s.build });
    } catch (e) {
      setState({ kind: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onShow = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [refresh]);

  const openSettings = useCallback(async () => (await getPlugin())?.api.openSettings(), []);
  const openAppInfo = useCallback(async () => (await getPlugin())?.api.openAppInfo(), []);
  return { state, refresh, openSettings, openAppInfo };
}

/**
 * Sends one report through WhatsApp by itself. Resolves "sent" only when the helper saw the message leave.
 * On "failed", WhatsApp is usually left open with the report, so the person can finish with 2 taps.
 */
export async function autoSend(text: string, group: string): Promise<Result> {
  const p = (await getPlugin())?.api;
  if (!p) return { status: "failed", reason: "helper-missing" };
  const id = String(Date.now());
  // If the page was paused while WhatsApp was in front, the answer may wait in the app: ask for it on return.
  return new Promise<Result>((resolve) => {
    let done = false;
    const finish = (r: Result) => {
      if (done) return;
      done = true;
      document.removeEventListener("visibilitychange", onShow);
      resolve(r);
    };
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      setTimeout(async () => {
        const r = await p.lastResult().catch(() => ({}) as Partial<Result>);
        if (r.id === id && r.status) finish(r as Result);
      }, 1500);
    };
    document.addEventListener("visibilitychange", onShow);
    p.send({ text, group, id, config: AUTOSEND_CONFIG }).then(finish, () => finish({ status: "failed", reason: "error" }));
  });
}

/** Explains a failed auto-send in plain words. */
export function autoSendProblem(reason?: string) {
  switch (reason) {
    case "group-not-found":
      return "WhatsApp couldn't find the group. Check that you're in it and that its name matches.";
    case "wrong-chat":
      return "A different chat opened, so nothing was sent automatically.";
    case "other-text-in-box":
      return "That chat already had other text typed, so nothing was sent automatically.";
    case "cancelled":
      return "You left WhatsApp before it was sent.";
    case "helper-off":
    case "helper-turned-off":
      return "Auto-send is off on this phone.";
    case "no-whatsapp":
      return "WhatsApp isn't installed on this phone.";
    default:
      return "WhatsApp didn't respond as expected.";
  }
}

/** The newest app build on the website, and this app's build (null in a browser). Shows "update" when older. */
export function useAppUpdate() {
  const [update, setUpdate] = useState(false);
  useEffect(() => {
    if (!isNativeApp()) return;
    (async () => {
      const r = await fetch("/WorkPing-version.json", { cache: "no-store" }).catch(() => null);
      if (!r?.ok) return;
      const latest = Number((await r.json().catch(() => ({})))?.build) || 0;
      const p = (await getPlugin())?.api;
      // Apps from before auto-send have no helper at all, so they are always older.
      const mine = p ? (await p.status().catch(() => ({ build: 0 }))).build : 0;
      if (latest > mine) setUpdate(true);
    })();
  }, []);
  return update;
}
