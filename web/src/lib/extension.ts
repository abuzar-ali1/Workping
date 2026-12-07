"use client";
// Talks to the WorkPing Chrome extension through window.postMessage.
// The extension's content script (bridge.js) runs on this web app's pages and relays to WhatsApp Web.

export type SendResult =
  | { ok: true; mode: "SENT" | "TYPED" }
  | { ok: false; code: "NO_EXTENSION" | "NOT_LOGGED_IN" | "GROUP_NOT_FOUND" | "TIMEOUT" | "FAILED"; error: string };

function call<T>(type: string, payload: unknown, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    const requestId = Math.random().toString(36).slice(2);
    const timer = setTimeout(() => {
      window.removeEventListener("message", onMsg);
      resolve(null);
    }, timeoutMs);
    function onMsg(e: MessageEvent) {
      if (e.source !== window || e.data?.source !== "workping-ext" || e.data?.requestId !== requestId) return;
      clearTimeout(timer);
      window.removeEventListener("message", onMsg);
      resolve(e.data.payload as T);
    }
    window.addEventListener("message", onMsg);
    window.postMessage({ source: "workping-app", type, requestId, payload }, window.location.origin);
  });
}

export async function pingExtension(): Promise<{ version: string } | null> {
  return call<{ version: string }>("PING", null, 1500);
}

export async function checkWhatsApp(): Promise<{ state: "LOGGED_IN" | "NOT_LOGGED_IN" | "NOT_OPEN" | "LOADING" } | null> {
  return call("STATUS", null, 5000);
}

export async function sendViaExtension(payload: {
  groupName: string;
  message: string;
  autoSend: boolean;
}): Promise<SendResult> {
  if (!(await pingExtension())) {
    return { ok: false, code: "NO_EXTENSION", error: "The WorkPing Chrome extension is not installed or not enabled." };
  }
  const res = await call<SendResult>("SEND_REPORT", payload, 120_000);
  return res ?? { ok: false, code: "TIMEOUT", error: "WhatsApp Web took too long to respond. Please try again." };
}

/** Ask the extension to (re)load today's scheduled reports, so it sends each one at its time. */
export async function syncScheduled() {
  await call("SCHEDULE_SYNC", null, 5000);
}

/** Tell the extension these reports are sent today, so it stops the reminder warnings for them. */
export async function reportDone(slots: ("START" | "MID" | "END")[]) {
  if (!slots.length) return;
  await call("REPORT_DONE", { slots }, 3000);
}

/** Stop the extension's alarm sound (the employee tapped the warning or the report page). */
export async function stopExtensionAlarm() {
  await call("STOP_ALARM", null, 2000);
}
