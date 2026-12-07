"use client";
import { useEffect } from "react";

/** Registers the service worker so WorkPing can be installed as an app and receive reminder notifications. */
export default function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      /* not available (e.g. private mode) – the site still works normally */
    });
  }, []);
  return null;
}
