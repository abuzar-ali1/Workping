"use client";
import { useEffect } from "react";
import { isNativeApp, listenForAppReminderTaps } from "@/lib/push";

/**
 * In a browser: registers the service worker so WorkPing can be installed as an app and get reminder notifications.
 * In the WorkPing Android app: makes a tapped reminder open its report.
 */
export default function PwaRegister() {
  useEffect(() => {
    if (isNativeApp()) {
      void listenForAppReminderTaps();
      return;
    }
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      /* not available (e.g. private mode): the site still works normally */
    });
  }, []);
  return null;
}
