"use client";
import { apiFetch } from "@/lib/http";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import PhoneSetup from "@/components/PhoneSetup";
import { useRouter, useSearchParams } from "next/navigation";
import Header from "@/components/Header";
import { AnimatedNumber, Dots, HeroBg, PageSkeleton, Skeleton, Spinner, SuccessCheck } from "@/components/ui";
import { isOlderVersion, LATEST_EXTENSION } from "@/lib/version";
import { checkWhatsApp, pingExtension, reportDone, sendViaExtension, syncScheduled, stopExtensionAlarm } from "@/lib/extension";
import { ALARM_SECONDS, onAlarmChange, playAlarm, stopAlarm, unlockAudio, useWebReminders, WARN_COUNT } from "@/lib/alarm";
import { buildWhatsAppMessage, nowInZone, openSlot, REMIND_KEY, slotWindows, to12h, toMinutes, type ScheduleTimes } from "@/lib/time";
import { APP_REMINDER_EVENT, isMobile, usePushStatus } from "@/lib/push";

const isAndroid = () => typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
import { autoSend, autoSendProblem, useAutoSend } from "@/lib/autosend";
import { AutoSendCard, AutoSendStatus, UpdateBanner } from "@/components/AppExtras";
import { AutoTasksSwitch, TaskCheck, useTasks } from "@/components/AutoTasks";

type Slot = "START" | "MID" | "END";
type User = { id: string; name: string; email: string; role: string; groupName: string; remindersOn?: boolean; checklist?: boolean };
type Report = {
  id: string; slot: Slot; status: string; error: string; rawText: string; polishedText: string; finalMessage: string;
  createdAt: string; sentAt: string | null; scheduledFor: string | null;
};
type WaState = "CHECKING" | "NO_EXTENSION" | "NOT_OPEN" | "LOADING" | "NOT_LOGGED_IN" | "LOGGED_IN";
// "confirm" = WhatsApp was opened with the report (phone / no extension); waiting for "Did you send it?"
type Step = "write" | "polishing" | "preview" | "sending" | "confirm" | "done";

const SLOTS: { id: Slot; label: string; short: string; emoji: string; key: "startTime" | "midTime" | "endTime"; prompt: string }[] = [
  { id: "START", label: "Morning report", short: "Morning", emoji: "🌅", key: "startTime", prompt: "What will you work on today?" },
  { id: "MID", label: "Mid-day report", short: "Mid-day", emoji: "☀️", key: "midTime", prompt: "What have you done so far today?" },
  { id: "END", label: "End-of-day report", short: "End of day", emoji: "🌙", key: "endTime", prompt: "What did you complete today?" },
];
const DEFAULT_SCHEDULE: ScheduleTimes = {
  timezone: "Asia/Karachi", startTime: "09:30", midTime: "13:30", endTime: "17:30", midOpen: "13:00", endOpen: "16:00", dayClose: "23:00",
};

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const clockTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** A sensible default time to schedule a report: its reminder time if still ahead, else ~15 minutes from now (inside its window). */
function defaultSendAt(s: ScheduleTimes, slot: Slot) {
  const w = slotWindows(s)[slot];
  const now = nowInZone(s.timezone).minutes;
  const remind = toMinutes(s[REMIND_KEY[slot]]);
  let m = remind > now ? remind : Math.ceil((now + 15) / 5) * 5;
  m = Math.max(m, w.open);
  if (m >= w.close) m = w.close - 1;
  return hhmm(m);
}

const FAIL_REASON: Record<string, string> = {
  NOT_SENT_IN_TIME: "Chrome was closed or offline at the scheduled time",
  NOT_LOGGED_IN: "WhatsApp Web was not logged in",
  GROUP_NOT_FOUND: "the WhatsApp group was not found",
  TIMEOUT: "WhatsApp Web did not respond",
};

function fmtGap(mins: number) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h ${m}m` : `${m} min`;
}

export default function Page() {
  return (
    <Suspense>
      <ReportPage />
    </Suspense>
  );
}

function ReportPage() {
  const router = useRouter();
  const params = useSearchParams();
  const paramSlot = params.get("slot");
  const warnParam = Number(params.get("warn") || 0);
  const [extVersion, setExtVersion] = useState("");
  const [alarmOn, setAlarmOn] = useState(false);
  useEffect(() => onAlarmChange(setAlarmOn), []);
  const [savingAlarms, setSavingAlarms] = useState(false);
  const toggleAlarms = async () => {
    if (!user || savingAlarms) return;
    const next = user.remindersOn === false;
    setSavingAlarms(true);
    setUser({ ...user, remindersOn: next }); // show it right away
    const r = await apiFetch("/api/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ remindersOn: next }) }).catch(() => null);
    if (!r || !r.ok) setUser({ ...user, remindersOn: !next }); // could not save: put it back
    if (!next) setAlert(null);
    setSavingAlarms(false);
  };
  const warnOf = Number(params.get("of") || WARN_COUNT);

  const [user, setUser] = useState<User | null>(null);
  const [schedule, setSchedule] = useState<ScheduleTimes | null>(null);
  const [raw, setRaw] = useState("");
  const [polished, setPolished] = useState("");
  const [step, setStep] = useState<Step>("write");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [pendingMessage, setPendingMessage] = useState("");
  const [pendingAuto, setPendingAuto] = useState(true);
  const [reports, setReports] = useState<Report[]>([]);
  // Auto mid-day / end-of-day reports from the morning tasks (reloads whenever a report changes).
  const tasks = useTasks(reports.map((r) => r.id + r.status).join());
  const [reportsLoaded, setReportsLoaded] = useState(false);
  const [wa, setWa] = useState<WaState>("CHECKING");
  const [loadError, setLoadError] = useState("");
  const [alert, setAlert] = useState<{ slot: Slot; n: number; of: number } | null>(
    warnParam > 0 && paramSlot && ["START", "MID", "END"].includes(paramSlot) ? { slot: paramSlot as Slot, n: warnParam, of: warnOf } : null
  );
  const [clock, tick] = useState(0); // bumps every 30 s so times and open/closed windows stay current
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">("default");
  const [composeFor, setComposeFor] = useState<Slot | null>(null); // a report picked by the employee (e.g. to schedule a later one)
  const [schedMode, setSchedMode] = useState(false);
  const [sendAt, setSendAt] = useState("");
  const [doneTitle, setDoneTitle] = useState("Report sent!");
  const [autoSendSetting, setAutoSendSetting] = useState(true);
  // Phone / no-extension sending: the report saved when WhatsApp was opened, keyed by its exact text.
  const linkReport = useRef<{ text: string; id: Promise<string | null> } | null>(null);
  const push = usePushStatus();
  const auto = useAutoSend(); // Android app: send through WhatsApp by itself
  const [autoProblem, setAutoProblem] = useState("");
  const [autoDebug, setAutoDebug] = useState(""); // what the helper saw, for finding the problem

  const sched = schedule ?? DEFAULT_SCHEDULE;
  // Only the report whose time window is open right now can be written (null = all closed, e.g. at night).
  const activeSlot: Slot | null = openSlot(sched);
  // The report being written: the one picked by the employee while its window hasn't closed, otherwise the open one.
  const minutesNow = nowInZone(sched.timezone).minutes;
  const composeSlot: Slot | null = composeFor && minutesNow < slotWindows(sched)[composeFor].close ? composeFor : activeSlot;
  const [workingSlot, setWorkingSlot] = useState<Slot | null>(composeSlot);

  const loadReports = useCallback(async () => {
    const r = await apiFetch("/api/reports");
    if (!r.ok) return;
    const data = await r.json();
    const list: Report[] = data.reports;
    setReports(list);
    setAutoSendSetting(data.autoSend !== false);
    setReportsLoaded(true);
    // Let the extension know which reports are already sent, so it doesn't keep warning.
    reportDone([...new Set(list.filter((x) => x.status === "SENT").map((x) => x.slot))]);
  }, []);

  const refreshWa = useCallback(async () => {
    const ext = await pingExtension();
    if (!ext) return setWa("NO_EXTENSION");
    setExtVersion(ext.version || "0");
    const s = await checkWhatsApp();
    setWa(s?.state ?? "NO_EXTENSION");
  }, []);

  useEffect(() => {
    (async () => {
      const r = await apiFetch("/api/me");
      if (r.status === 401) return router.replace("/login");
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return setLoadError(data.error || "Could not load the page.");
      setUser(data.user);
      loadReports();
    })();
    apiFetch("/api/schedule").then(async (r) => r.ok && setSchedule(await r.json()));
    refreshWa();
    setNotifPerm("Notification" in window ? Notification.permission : "unsupported");
    const t = setInterval(refreshWa, 15000);
    const clockTimer = setInterval(() => tick((x) => x + 1), 30000);
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock);
    return () => {
      clearInterval(t);
      clearInterval(clockTimer);
      window.removeEventListener("pointerdown", unlock);
    };
  }, [router, loadReports, refreshWa]);


  // Android app: a reminder arrived while WorkPing is open (the alarm is already ringing): show its warning.
  useEffect(() => {
    const onReminder = (e: Event) => {
      const url = (e as CustomEvent<{ url: string }>).detail?.url || "/";
      const q = new URL(url, window.location.origin).searchParams;
      const slot = q.get("slot");
      const n = Number(q.get("warn") || 0);
      if (slot && ["START", "MID", "END"].includes(slot) && n > 0) setAlert({ slot: slot as Slot, n, of: Number(q.get("of") || WARN_COUNT) });
    };
    window.addEventListener(APP_REMINDER_EVENT, onReminder);
    return () => window.removeEventListener(APP_REMINDER_EVENT, onReminder);
  }, []);

  // The employee cancelled the alarm: stop it here and in the Chrome extension.
  const silenceAlarms = useCallback(() => {
    stopAlarm();
    void stopExtensionAlarm();
  }, []);
  // The extension opened this page for a warning while its alarm rings: any tap or key press here stops it.
  useEffect(() => {
    if (!alert || wa === "NO_EXTENSION" || wa === "CHECKING") return;
    const off = () => void stopExtensionAlarm();
    window.addEventListener("pointerdown", off, true);
    window.addEventListener("keydown", off, true);
    return () => {
      window.removeEventListener("pointerdown", off, true);
      window.removeEventListener("keydown", off, true);
    };
  }, [alert, wa]);

  const sentToday = useCallback((s: Slot) => reports.some((r) => r.slot === s && r.status === "SENT"), [reports]);
  const scheduledOf = useCallback((s: Slot) => reports.find((r) => r.slot === s && r.status === "SCHEDULED"), [reports]);
  // A scheduled report counts as handled: no more warnings for it.
  const handled = useCallback((s: Slot) => sentToday(s) || !!scheduledOf(s), [sentToday, scheduledOf]);

  // Reminders in this tab when the Chrome extension is not installed (laptops without it, and phones while
  // the WorkPing app is open): the alarm sound + pop-up. A device that already gets the server's phone
  // notification doesn't get a second notification from here, only the sound and pop-up.
  useWebReminders({
    enabled: wa === "NO_EXTENSION" && !!user && user.remindersOn !== false,
    osNotify: push.state !== "on",
    schedule,
    isSent: handled,
    onWarn: (s, n) => {
      setAlert({ slot: s, n, of: WARN_COUNT });
    },
  });

  // When a window closes (e.g. at 1:00 PM), drop the half-finished report of the closed one.
  useEffect(() => {
    if (composeSlot === workingSlot) return;
    if (workingSlot && (polished || pendingId || step === "preview")) {
      setError(`The ${SLOTS.find((x) => x.id === workingSlot)!.label.toLowerCase()} window has closed, so it can no longer be sent.`);
      setPolished("");
      setPendingId(null);
      setStep("write");
    }
    setWorkingSlot(composeSlot);
  }, [composeSlot, workingSlot, polished, pendingId, step]);

  function pickSlot(slot: Slot) {
    if (slot === composeSlot) return;
    setComposeFor(slot);
    setWorkingSlot(slot);
    setPolished("");
    setPendingId(null);
    setError("");
    setNotice("");
    setStep("write");
    setSchedMode(slot !== activeSlot);
    setSendAt(defaultSendAt(sched, slot));
  }

  async function polish() {
    if (!composeSlot) return;
    setError("");
    setAutoProblem("");
    setStep("polishing");
    const r = await apiFetch("/api/polish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: raw, slot: composeSlot }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      setError(data.error || "Could not polish the text.");
      setStep("write");
      return;
    }
    setPolished(data.polished);
    if (!sendAt) setSendAt(defaultSendAt(sched, composeSlot));
    setStep("preview");
  }

  async function deliver(id: string, message: string, groupName: string, autoSend: boolean, slot: Slot) {
    const result = await sendViaExtension({ groupName, message, autoSend });
    if (result.ok) {
      await apiFetch(`/api/reports/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "SENT" }),
      });
      reportDone([slot]);
      if (alert?.slot === slot) setAlert(null);
      setDoneTitle("Report sent!");
      setNotice(result.mode === "TYPED" ? `Your report is typed in "${groupName}". Press Enter in WhatsApp to send it.` : `Report sent to "${groupName}".`);
      setPendingId(null);
      setRaw("");
      setPolished("");
      setStep("done");
    } else {
      const msg =
        result.code === "NOT_LOGGED_IN"
          ? "Please log in to your WhatsApp Web. A WhatsApp tab is open: scan the QR code with your phone, then click Try again."
          : result.code === "GROUP_NOT_FOUND"
            ? `The group "${groupName}" was not found in your WhatsApp. Ask your admin to check the group name.`
            : result.code === "NO_EXTENSION"
              ? "The WorkPing Chrome extension is not installed or is turned off. You can copy the report and paste it in WhatsApp yourself."
              : result.error;
      await apiFetch(`/api/reports/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "FAILED", error: result.code }),
      });
      setPendingId(id);
      setPendingMessage(message);
      setPendingAuto(autoSend);
      setError(msg);
      setStep("preview");
    }
    loadReports();
    refreshWa();
  }

  async function send() {
    if (!user || !activeSlot || composeSlot !== activeSlot) return;
    setError("");
    setNotice("");
    setStep("sending");
    if (pendingId) {
      // Retry the same report so the history doesn't fill with duplicates.
      return deliver(pendingId, pendingMessage, user.groupName, pendingAuto, activeSlot);
    }
    const r = await apiFetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slot: activeSlot, rawText: raw, polishedText: polished }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      setError(data.error || "Could not save the report.");
      setStep("preview");
      return;
    }
    await deliver(data.id, data.message, data.groupName, data.autoSend, activeSlot);
  }

  // ---- Phone / no extension: open WhatsApp with the report written, then ask "Did you send it?" ----

  // Called when the "Send via WhatsApp" link is tapped. The link itself opens WhatsApp (it must be a direct tap
  // for phones to allow it); here we only save the report in the background.
  function openedWhatsApp() {
    if (!activeSlot) return;
    saveLinkReport();
    setAutoProblem("");
    setError("");
    setNotice("");
    setStep("confirm");
  }

  // Saves the report (once per exact text) before it goes out through the WhatsApp app.
  function saveLinkReport() {
    if (!linkReport.current || linkReport.current.text !== polished) {
      const body = JSON.stringify({ slot: activeSlot, rawText: raw, polishedText: polished });
      const id = apiFetch("/api/reports", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true })
        .then(async (r) => {
          const data = await r.json().catch(() => ({}));
          if (!r.ok) {
            setError(data.error || "Could not save the report.");
            setStep("preview");
            return null;
          }
          return data.id as string;
        });
      linkReport.current = { text: polished, id };
    }
    return linkReport.current.id;
  }

  // Android app with auto-send on: WorkPing opens WhatsApp, picks the group and presses Send by itself.
  // If anything looks different, it stops and WhatsApp stays open, so the person finishes with 2 taps.
  async function sendAutomatically() {
    if (!activeSlot || !composeSlot || !user) return;
    setError("");
    setNotice("");
    setAutoProblem("");
    // Android only sends automatically: if this phone can't, say exactly what to do (in red).
    const blocked: Record<string, string> = {
      loading: "Still checking auto-send… wait a second and press Send again.",
      none: "Open the WorkPing app (the green W icon in your app list) to send. Sending works only from the app.",
      "old-app": "Please update the WorkPing app first (download WorkPing.apk again and choose Update).",
      off: "Auto-send is off. Turn it on in the yellow box at the top (one time), then press Send again.",
      "no-whatsapp": "Please install WhatsApp (or WhatsApp Business) on this phone, then press Send again.",
      error: auto.state.kind === "error" ? `Auto-send problem: ${auto.state.detail}` : "",
    };
    if (auto.state.kind !== "on") {
      setError(blocked[auto.state.kind] || "Auto-send isn't ready on this phone.");
      if (auto.state.kind === "off") window.scrollTo({ top: 0, behavior: "smooth" });
      void auto.refresh();
      return;
    }
    setStep("sending");
    const id = await saveLinkReport();
    if (!id) return; // couldn't save: the error is already shown
    const message = buildWhatsAppMessage({ slot: composeSlot, day: nowInZone(sched.timezone).day, body: polished });
    const r = await autoSend(message, user.groupName);
    if (r.status === "sent") {
      await confirmSentByLink();
      return;
    }
    // Nothing is marked as sent: show the reason in red, with "Try again" (and "I sent it myself" if they did).
    setError(
      r.reason === "unconfirmed"
        ? `Not sure it was sent: ${autoSendProblem(r.reason)} Check the group in WhatsApp. If your report is there, tap “✓ I sent it myself”; if not, tap Try again.`
        : `Couldn't send: ${autoSendProblem(r.reason)} Please open WhatsApp and press Try again. (code: ${r.reason || "unknown"})`,
    );
    setAutoProblem(r.reason || "failed");
    setAutoDebug(`WorkPing auto-send: ${r.reason || "unknown"}\n${r.debug || "(no details from the app)"}`);
    setStep("preview");
    void auto.refresh();
  }

  async function confirmSentByLink() {
    const id = await linkReport.current?.id;
    if (!id || !activeSlot) return;
    setStep("sending");
    const r = await apiFetch(`/api/reports/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "SENT" }),
    });
    if (!r.ok) {
      setError((await r.json().catch(() => ({}))).error || "Could not mark it as sent.");
      setStep("confirm");
      return;
    }
    reportDone([activeSlot]);
    if (alert?.slot === activeSlot) setAlert(null);
    linkReport.current = null;
    setAutoProblem("");
    setDoneTitle("Report sent!");
    setNotice(`Great – your report is marked as sent to "${user?.groupName}".`);
    setRaw("");
    setPolished("");
    setStep("done");
    loadReports();
  }

  // Save the report now; the employee's Chrome extension sends it at the chosen time.
  async function scheduleReport() {
    if (!user || !composeSlot || !sendAt) return;
    setError("");
    setNotice("");
    setStep("sending");
    const r = await apiFetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slot: composeSlot, rawText: raw, polishedText: polished, sendAt }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      setError(data.error || "Could not schedule the report.");
      setStep("preview");
      return;
    }
    await syncScheduled();
    if (alert?.slot === composeSlot) setAlert(null);
    setDoneTitle("Report scheduled!");
    setNotice(`It will be sent to "${data.groupName}" at ${to12h(sendAt)} from your own WhatsApp. Keep Chrome open with WhatsApp Web logged in.`);
    setRaw("");
    setPolished("");
    setPendingId(null);
    setStep("done");
    loadReports();
  }

  async function cancelScheduled(r: Report) {
    if (!confirm(`Cancel the report scheduled for ${clockTime(r.scheduledFor!)}?`)) return;
    const res = await apiFetch(`/api/reports/${r.id}`, { method: "DELETE" });
    if (!res.ok) setError((await res.json().catch(() => ({}))).error || "Could not cancel it.");
    else setNotice("Scheduled report cancelled.");
    await syncScheduled();
    loadReports();
  }

  // A scheduled report that couldn't be sent: load it so the employee can send it now with one click.
  // The auto mid-day report, opened as a new report ready to send now: it goes the normal way on any device
  // (Chrome extension, phone app or WhatsApp link). Once it's sent, the waiting auto report is removed.
  function openAutoReport(r: Report) {
    setComposeFor(r.slot);
    setWorkingSlot(r.slot);
    setRaw(r.rawText);
    setPolished(r.polishedText);
    setPendingId(null);
    setSchedMode(false);
    setError("");
    setNotice("");
    setStep("preview");
  }

  function retryScheduled(r: Report) {
    setComposeFor(r.slot);
    setWorkingSlot(r.slot);
    setRaw(r.rawText);
    setPolished(r.polishedText);
    setPendingId(r.id);
    setPendingMessage(r.finalMessage);
    setPendingAuto(autoSendSetting);
    setSchedMode(false);
    setError("");
    setNotice("");
    setStep("preview");
  }

  async function copyText(text: string) {
    await navigator.clipboard.writeText(text);
    setNotice("Copied. Paste it into your WhatsApp group.");
  }

  async function enableNotifications() {
    unlockAudio();
    const p = await Notification.requestPermission();
    setNotifPerm(p);
    if (p === "granted") new Notification("WorkPing reminders are on ✓", { body: "You'll get an alarm at each report time while this tab is open." });
  }

  const timeline = useMemo(() => {
    const { minutes } = nowInZone(sched.timezone);
    const win = slotWindows(sched);
    return SLOTS.map((s) => {
      const w = win[s.id];
      const at = toMinutes(sched[s.key]);
      const list = reports.filter((r) => r.slot === s.id);
      const best = list.find((r) => r.status === "SENT") ?? list[0];
      const scheduled = list.find((r) => r.status === "SCHEDULED");
      const state: SlotState =
        best?.status === "SENT" ? "sent" : scheduled ? "scheduled" : minutes >= w.close ? "missed" : minutes < w.open ? "upcoming" : minutes >= at ? "due" : "open";
      return {
        ...s, time: sched[s.key], opensAt: to12h(w.openAt), closesAt: to12h(w.closeAt),
        state, sentAt: best?.sentAt, sentScheduledFor: best?.status === "SENT" ? best.scheduledFor : null, opensIn: w.open - minutes, closesIn: w.close - minutes, scheduled,
        failedSchedule: !best || best.status !== "FAILED" || !best.scheduledFor ? null : best,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sched, reports, clock]);

  if (loadError)
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <div className="card animate-pop p-8 text-center">
          <span className="text-4xl">😕</span>
          <p className="mb-5 mt-3 text-sm text-red-700">{loadError}</p>
          <button className="btn-primary" onClick={() => location.reload()}>↻ Try again</button>
        </div>
      </div>
    );
  if (!user) return <PageSkeleton />;

  const doneCount = timeline.filter((t) => t.state === "sent").length;
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: sched.timezone, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const today = new Intl.DateTimeFormat("en-GB", { timeZone: sched.timezone, weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const current = timeline.find((s) => s.id === composeSlot);
  const canSendNow = composeSlot !== null && composeSlot === activeSlot;
  const scheduling = schedMode || !canSendNow;
  const win = current ? slotWindows(sched)[current.id] : null;
  const nextOpen = timeline.find((t) => t.state === "upcoming");
  const busy = step === "polishing" || step === "sending";
  const stepIndex = step === "write" || step === "polishing" ? 0 : step === "done" ? 2 : 1;
  // No extension on this device (phones, or a laptop without it): send through the WhatsApp app instead.
  const viaLink = wa === "NO_EXTENSION";
  const waLink =
    composeSlot && polished.trim()
      ? `https://wa.me/?text=${encodeURIComponent(buildWhatsAppMessage({ slot: composeSlot, day: nowInZone(sched.timezone).day, body: polished }))}`
      : "";

  return (
    <>
      <Header name={user.name} isAdmin={user.role === "ADMIN"} checklist={user.checklist} active="report" />

      {/* Hero */}
      <div className="hero pb-20 pt-8">
        <HeroBg />
        <div className="relative mx-auto flex max-w-5xl flex-wrap items-end justify-between gap-4 px-4">
          <div>
            <p className="animate-fade-up text-sm font-medium text-emerald-100/90">{today}</p>
            <h1 className="mt-1 animate-fade-up text-2xl font-extrabold tracking-tight [animation-delay:80ms] sm:text-4xl">
              {greeting}, {user.name.split(" ")[0]} <span className="inline-block origin-[70%_70%] animate-wiggle [animation-iteration-count:2]">👋</span>
            </h1>
            <p className="mt-1.5 animate-fade-up text-emerald-100 [animation-delay:160ms]">
              {!reportsLoaded ? <span className="inline-block h-4 w-44 animate-pulse rounded bg-white/20 align-middle" /> : doneCount === 3 ? "All 3 reports sent today. Great work! 🎉" : <><b className="text-white"><AnimatedNumber value={doneCount} /> of 3</b> reports sent today</>}
            </p>
          </div>
          <div className="animate-fade-up [animation-delay:240ms]"><WaBadge state={wa} /></div>
        </div>
      </div>

      <main className="relative mx-auto -mt-14 max-w-5xl space-y-5 px-4 pb-10">
        <UpdateBanner />
        <AutoSendCard auto={auto} />
        <AutoSendStatus auto={auto} />
        {extVersion && isOlderVersion(extVersion, LATEST_EXTENSION) && (
          <div className="card animate-fade-up border-2 border-amber-300 bg-amber-50 p-5">
            <p className="font-bold text-amber-900">🔄 Please update your WorkPing extension (you have v{extVersion}, the new one is v{LATEST_EXTENSION})</p>
            <p className="mt-1 text-sm text-amber-900/80">
              The new version has the new alarm: the same sound for all 3 reminders, ringing for 5 seconds or until you click it away, and nothing after the 3rd. Your old version still plays the old sound until you update.
            </p>
            <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-sm text-amber-900/90">
              <li>Click <b>Download update</b> and unzip it.</li>
              <li>Replace your old <b>WorkPing-extension</b> folder with the new one (same place).</li>
              <li>Open <code className="rounded bg-white/70 px-1">chrome://extensions</code> and click the reload ↻ icon on WorkPing.</li>
              <li>Reload this page. This message disappears when it worked.</li>
            </ol>
            <div className="mt-3 flex flex-wrap gap-2">
              <a href="/WorkPing-extension.zip" download className="btn-primary text-sm">⬇️ Download update</a>
              <a href="/setup" className="btn-secondary text-sm">Full setup guide</a>
            </div>
          </div>
        )}
        {alert && alert.slot === activeSlot && !handled(alert.slot) && user.remindersOn !== false && <WarningBanner alert={alert} onWrite={() => { silenceAlarms(); setAlert(null); document.getElementById("raw")?.focus(); }} onClose={() => { silenceAlarms(); setAlert(null); }} />}

        {/* Timeline */}
        <section className="grid gap-3 sm:grid-cols-3">
          {timeline.map((t, i) => {
            const selected = t.id === composeSlot;
            const pickable = t.state !== "missed" && t.state !== "sent";
            const live = t.state === "open" || t.state === "due";
            const elapsed = live ? Math.min(100, Math.max(0, (-t.opensIn / (t.closesIn - t.opensIn)) * 100)) : t.state === "upcoming" ? 0 : 100;
            return (
              <div
                key={t.id}
                style={{ "--i": i } as React.CSSProperties}
                role={pickable && !selected ? "button" : undefined}
                tabIndex={pickable && !selected ? 0 : undefined}
                onClick={() => pickable && pickSlot(t.id)}
                onKeyDown={(e) => pickable && e.key === "Enter" && pickSlot(t.id)}
                className={`card card-hover stagger relative animate-fade-up overflow-hidden p-4 ${pickable && !selected ? "cursor-pointer" : ""} ${selected ? "border-emerald-400 ring-4 ring-emerald-500/15" : t.state === "sent" ? "" : "bg-slate-50/80"}`}
              >
                {selected && <span className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-emerald-400/15 blur-2xl" />}
                <div className="relative flex items-start justify-between">
                  <span className={`grid h-11 w-11 place-items-center rounded-xl text-2xl transition-transform duration-300 ${selected ? "bg-emerald-50 ring-1 ring-emerald-200" : "bg-white ring-1 ring-slate-200"}`}>{t.emoji}</span>
                  {reportsLoaded ? <SlotPill state={t.state} /> : <Skeleton className="h-5 w-16 rounded-full" />}
                </div>
                <p className="relative mt-3 font-bold text-slate-900">{t.label}</p>
                <p className="relative text-sm text-slate-500">{t.opensAt} – {t.closesAt}</p>
                {!reportsLoaded ? <Skeleton className="relative mt-2 h-3 w-28" /> : <p className={`relative mt-1 text-xs font-medium ${live ? "text-amber-600" : t.state === "sent" ? "text-emerald-600" : t.state === "missed" ? "text-red-500" : "text-slate-400"}`}>
                  {t.state === "sent" && t.sentAt && (
                    <>
                      ✓ Sent at {new Date(t.sentAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                      {t.sentScheduledFor && Date.parse(t.sentAt) - Date.parse(t.sentScheduledFor) >= 2 * 60000 && (
                        <span className="text-slate-500"> (scheduled for {clockTime(t.sentScheduledFor)})</span>
                      )}
                    </>
                  )}
                  {t.state === "upcoming" && <>🔒 Opens in {fmtGap(t.opensIn)} · <span className="text-indigo-600">click to schedule</span></>}
                  {t.state === "scheduled" && t.scheduled?.scheduledFor && <span className="text-indigo-600">⏰ Will send at {clockTime(t.scheduled.scheduledFor)}</span>}
                  {live && <>⏳ Closes in {fmtGap(t.closesIn)}</>}
                  {t.state === "missed" && <>Closed – not sent</>}
                </p>}
                <span className="absolute inset-x-0 bottom-0 h-1 bg-slate-100">
                  <span
                    className={`block h-full transition-[width] duration-1000 ease-out ${t.state === "sent" ? "bg-gradient-to-r from-emerald-400 to-teal-500" : t.state === "scheduled" ? "bg-gradient-to-r from-indigo-300 to-violet-400" : live ? "bg-gradient-to-r from-amber-300 to-orange-400" : t.state === "missed" ? "bg-red-300" : ""}`}
                    style={{ width: `${t.state === "sent" ? 100 : elapsed}%` }}
                  />
                </span>
              </div>
            );
          })}
        </section>

        <TaskCheck
          data={tasks.data}
          reload={tasks.load}
          canSendNow={activeSlot === "MID" && !sentToday("MID")}
          onSendNow={async (id) => {
            // Open the auto mid-day report in the send box, ready to send now (same as sending any report).
            const r = await apiFetch("/api/reports").then((x) => x.json()).catch(() => null);
            const rep = (r?.reports as Report[] | undefined)?.find((x) => x.id === id);
            if (!rep) return setError("Could not open the report. Reload the page and try again.");
            openAutoReport(rep);
            setTimeout(() => document.getElementById("composer")?.scrollIntoView({ behavior: "smooth" }), 100);
          }}
        />

        <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
          {/* Composer */}
          {!current ? (
            <section className="card grid h-fit animate-fade-up place-items-center self-start p-10 text-center [animation-delay:200ms]">
              <span className="grid h-20 w-20 animate-float place-items-center rounded-full bg-gradient-to-br from-indigo-100 to-slate-100 text-5xl">🌙</span>
              <h2 className="mt-4 text-lg font-bold">Reports are closed right now</h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500">
                {nextOpen ? <>The {nextOpen.label.toLowerCase()} opens at <b>{nextOpen.opensAt}</b>.</> : <>The morning report opens at <b>{to12h(sched.startTime)}</b> on the next work day.</>}
              </p>
              <ul className="mt-5 w-full max-w-xs space-y-1.5 text-sm text-slate-600">
                {timeline.map((t) => <li key={t.id} className="flex justify-between rounded-lg bg-slate-50 px-3 py-1.5"><span>{t.emoji} {t.short}</span><b>{t.opensAt} – {t.closesAt}</b></li>)}
              </ul>
              {error && <p className="mt-4 animate-shake rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            </section>
          ) : (
          <section id="composer" className="card animate-fade-up scroll-mt-24 overflow-hidden [animation-delay:200ms]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-emerald-50/70 to-transparent px-5 py-4">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-bold">
                  {current.emoji} {current.label}
                  {canSendNow ? (
                    <span className="relative ml-1 flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" /></span>
                  ) : (
                    <span className="ml-1 rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-700">opens {current.opensAt}</span>
                  )}
                </h2>
                <p className="text-sm text-slate-500">{current.prompt} <span className="text-slate-400">· {canSendNow ? `open until ${current.closesAt}` : `write it now and schedule it for ${current.opensAt} – ${current.closesAt}`}</span></p>
              </div>
              <Stepper index={stepIndex} />
            </div>

            {step === "done" ? (
              <div className="flex animate-fade-in flex-col items-center px-5 py-10 text-center">
                <SuccessCheck className="h-16 w-16" />
                <h3 className="mt-4 text-xl font-bold">{doneTitle}</h3>
                <p className="mt-1 max-w-md text-sm text-slate-500">{notice}</p>
                <button className="btn-secondary mt-6" onClick={() => { setNotice(""); setStep("write"); }}>✍️ Write an update</button>
              </div>
            ) : (
            <div className="p-5">
              {!user.groupName && (
                <p className="mb-4 animate-fade-up rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">The team WhatsApp group is not set yet. Ask your admin to set it.</p>
              )}
              {current.scheduled?.scheduledFor && step === "write" && (
                <div className="mb-4 flex animate-fade-up flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-800">
                  <span>⏰ This report is scheduled for <b>{clockTime(current.scheduled.scheduledFor)}</b>. Writing a new one replaces it.</span>
                  <button className="text-xs font-semibold text-indigo-700 underline-offset-2 hover:underline" onClick={() => cancelScheduled(current.scheduled!)}>Cancel schedule</button>
                </div>
              )}
              {current.failedSchedule && step === "write" && (
                <div className="mb-4 flex animate-fade-up flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                  <span>Your scheduled report was not sent ({FAIL_REASON[current.failedSchedule.error] || "sending failed"}).</span>
                  {canSendNow && <button className="btn-primary py-1.5 text-xs" onClick={() => retryScheduled(current.failedSchedule!)}>Send it now</button>}
                </div>
              )}
              {sentToday(current.id) && step === "write" && (
                <p className="mb-4 animate-fade-up rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">✓ You already sent this report today. You can send an update if you want.</p>
              )}

              <label className="label" htmlFor="raw">Write in your own words – any language is fine</label>
              <div className="relative">
                <textarea
                  id="raw"
                  className={`input min-h-40 resize-y text-[15px] leading-relaxed ${step === "polishing" ? "opacity-60" : ""}`}
                  placeholder="e.g. aaj client ki website ka login page fix kiya, then meeting with design team about new banner"
                  value={raw}
                  onChange={(e) => { setRaw(e.target.value); if (step !== "write") { setStep("write"); setPendingId(null); } }}
                  disabled={busy}
                />
                {step === "polishing" && (
                  <div className="absolute inset-0 grid animate-fade-in place-items-center overflow-hidden rounded-xl">
                    <div className="absolute inset-0 animate-shimmer bg-[linear-gradient(110deg,transparent_25%,rgb(16_185_129/0.14)_50%,transparent_75%)] bg-[length:200%_100%]" />
                    <span className="relative flex items-center gap-2 rounded-full bg-white/95 px-4 py-2 text-sm font-semibold text-emerald-700 shadow-lg ring-1 ring-emerald-100">
                      <span className="animate-spin [animation-duration:2.5s]">✨</span> AI is polishing your report <Dots />
                    </span>
                  </div>
                )}
              </div>

              {(step === "write" || step === "polishing") && (
                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-400 tabular-nums">{raw.trim().length > 0 && `${raw.trim().length} characters`}</span>
                  <button className="btn-primary px-5" onClick={polish} disabled={raw.trim().length < 3 || step === "polishing" || !user.groupName}>
                    {step === "polishing" ? <><Spinner /> Polishing…</> : "✨ Polish with AI"}
                  </button>
                </div>
              )}

              {(step === "preview" || step === "sending" || step === "confirm") && (
                <div className="mt-5 animate-fade-up">
                  <label className="label flex items-center gap-2" htmlFor="polished">
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-700">✨ AI</span>
                    Polished report – check it and edit if needed
                  </label>
                  <div className={`relative rounded-2xl bg-gradient-to-br from-[#dff3ea] to-[#e9f6f1] p-3 ${step === "sending" ? "animate-pulse" : ""}`}>
                    <textarea
                      id="polished"
                      className="input min-h-40 resize-y border-transparent bg-white text-[15px] leading-relaxed shadow-sm"
                      value={polished}
                      onChange={(e) => { setPolished(e.target.value); setPendingId(null); }}
                      disabled={step === "sending" || step === "confirm"}
                    />
                  </div>
                  {step === "confirm" ? (
                    <div className="mt-4 animate-pop rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-4 text-center">
                      <p className="text-base font-bold text-emerald-900">Did you send it in WhatsApp?</p>
                      <p className="mt-1 text-sm text-emerald-800/80">
                        In WhatsApp, pick the group <b>“{user.groupName}”</b>, then tap <b>Send</b>. Come back here when it’s sent.
                      </p>
                      <div className="mt-4 grid gap-2 sm:grid-cols-2">
                        <button className="btn-primary py-3 text-base" onClick={confirmSentByLink}>✓ Yes, I sent it</button>
                        <a className="btn-secondary py-3 text-base" href={waLink} target="_blank" rel="noopener noreferrer" onClick={openedWhatsApp}>↗ Open WhatsApp again</a>
                      </div>
                      <button className="mt-3 text-sm font-semibold text-slate-500 underline-offset-2 hover:underline" onClick={() => setStep("preview")}>✏️ Edit the report</button>
                    </div>
                  ) : null}
                  {!pendingId && win && step !== "confirm" && (
                    <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                      <div className="inline-flex rounded-xl bg-white p-1 text-sm font-semibold ring-1 ring-slate-200">
                        <button
                          type="button"
                          disabled={!canSendNow || step === "sending"}
                          onClick={() => setSchedMode(false)}
                          className={`rounded-lg px-3 py-1.5 transition ${!scheduling ? "bg-emerald-600 text-white shadow-sm" : "text-slate-600 hover:text-slate-900 disabled:opacity-40"}`}
                        >
                          Send now
                        </button>
                        <button
                          type="button"
                          disabled={step === "sending"}
                          onClick={() => { setSchedMode(true); if (!sendAt) setSendAt(defaultSendAt(sched, current.id)); }}
                          className={`rounded-lg px-3 py-1.5 transition ${scheduling ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
                        >
                          ⏰ Schedule
                        </button>
                      </div>
                      {scheduling && (
                        <label className="flex animate-fade-in flex-wrap items-center gap-2 text-sm text-slate-600">
                          Send at
                          <input
                            type="time"
                            className="input w-auto py-1.5"
                            value={sendAt}
                            min={hhmm(Math.max(win.open, minutesNow + 1))}
                            max={hhmm(win.close - 1)}
                            onChange={(e) => setSendAt(e.target.value)}
                            disabled={step === "sending"}
                          />
                          <span className="text-xs text-slate-400">between {current.opensAt} and {current.closesAt}</span>
                        </label>
                      )}
                      {scheduling && wa === "NO_EXTENSION" && (
                        <p className="w-full text-xs text-red-600">Scheduling works only on a laptop with the WorkPing Chrome extension. <a href="/setup" className="font-semibold underline">How to set it up</a></p>
                      )}
                    </div>
                  )}
                  {step !== "confirm" && <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <button className="btn-secondary" onClick={polish} disabled={step === "sending"}>↻ Polish again</button>
                    {pendingId && <button className="btn-secondary" onClick={() => copyText(pendingMessage)}>📋 Copy text</button>}
                    {scheduling ? (
                      <button className="btn-primary px-5" onClick={scheduleReport} disabled={step === "sending" || !polished.trim() || !sendAt || wa === "NO_EXTENSION"}>
                        {step === "sending" ? <><Spinner /> Scheduling…</> : <>⏰ Schedule for {sendAt ? to12h(sendAt) : "…"}</>}
                      </button>
                    ) : viaLink && !pendingId && isAndroid() ? (
                      <>
                        {autoProblem && step !== "sending" && (
                          <>
                            {autoDebug && <button className="btn-secondary" onClick={() => navigator.clipboard.writeText(autoDebug).then(() => setNotice("Details copied: paste them to Claude."), () => setNotice("Couldn't copy: take a screenshot of the details below instead."))}>📋 Copy details</button>}
                            <button className="btn-secondary" onClick={confirmSentByLink}>✓ I sent it myself</button>
                          </>
                        )}
                        <button className="btn-primary w-full px-5 py-3 text-base sm:w-auto" onClick={sendAutomatically} disabled={step === "sending" || !polished.trim() || !user.groupName}>
                          {step === "sending" ? <><Spinner /> Sending in WhatsApp…</> : autoProblem ? <>↻ Try again</> : <><WhatsAppIcon /> Send to “{user.groupName}” →</>}
                        </button>
                      </>
                    ) : viaLink && !pendingId ? (
                      <a
                        className={`btn-primary w-full px-5 py-3 text-base sm:w-auto ${step === "sending" || !polished.trim() ? "pointer-events-none opacity-50" : ""}`}
                        href={waLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={openedWhatsApp}
                      >
                        <WhatsAppIcon /> Send via WhatsApp
                      </a>
                    ) : (
                      <button className="btn-primary px-5" onClick={send} disabled={step === "sending" || !polished.trim()}>
                        {step === "sending" ? <><Spinner /> Sending via WhatsApp…</> : pendingId ? "↻ Try again" : <>Send to “{user.groupName}” →</>}
                      </button>
                    )}
                  </div>}
                </div>
              )}

              {error && <p key={error} className="mt-4 animate-shake rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              {autoProblem && autoDebug && (
                <details className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <summary className="cursor-pointer font-semibold">Details (for fixing the problem)</summary>
                  <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words">{autoDebug}</pre>
                </details>
              )}
              {notice && (
                <p key={notice} className="mt-4 flex animate-pop items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm font-medium text-emerald-800">
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-emerald-600 text-xs text-white">✓</span> {notice}
                </p>
              )}
            </div>
            )}
          </section>
          )}

          {/* Side panel */}
          <aside className="space-y-5">
            <AutoTasksSwitch data={tasks.data} reload={tasks.load} onChanged={() => { syncScheduled().catch(() => {}); loadReports(); }} />
            <div className="card animate-fade-up p-5 [animation-delay:280ms]">
              <h3 className="mb-4 text-xs font-bold uppercase tracking-wider text-slate-500">Today&apos;s progress</h3>
              <div className="mb-4 flex items-center gap-4">
                <ProgressRing value={doneCount / 3} />
                <div>
                  <p className="text-2xl font-extrabold text-slate-900"><AnimatedNumber value={doneCount} /><span className="text-base font-semibold text-slate-400">/3</span></p>
                  <p className="text-xs text-slate-500">reports sent</p>
                </div>
              </div>
              <ul className="space-y-2 text-sm">
                {timeline.map((t) => (
                  <li key={t.id} className="flex items-center justify-between">
                    <span className="text-slate-700">{t.emoji} {t.short}</span>
                    {reportsLoaded ? <SlotPill state={t.state} /> : <Skeleton className="h-5 w-14 rounded-full" />}
                  </li>
                ))}
              </ul>
              <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                Sends to <b className="text-slate-700">{user.groupName || "not set"}</b>
              </p>
            </div>

            <div className="card animate-fade-up p-5 [animation-delay:360ms]">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Reminders</h3>
                <button
                  role="switch"
                  aria-checked={user.remindersOn !== false}
                  aria-label="Report alarms on or off"
                  onClick={toggleAlarms}
                  disabled={savingAlarms}
                  className="flex items-center gap-2 text-xs font-semibold text-slate-600 disabled:opacity-60"
                >
                  {user.remindersOn !== false ? "On" : "Off"}
                  <span className={`relative h-6 w-11 rounded-full transition-colors ${user.remindersOn !== false ? "bg-emerald-500" : "bg-slate-300"}`}>
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${user.remindersOn !== false ? "left-[22px]" : "left-0.5"}`} />
                  </span>
                </button>
              </div>
              {user.remindersOn === false ? (
                <div className="animate-fade-in rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
                  <p className="font-semibold text-slate-700">🔕 Alarms are off</p>
                  <p className="mt-1">You won&apos;t get any report alarms, sounds or popups – here or from the WorkPing extension. You can still write and send reports any time. Turn the switch on to get reminders again.</p>
                </div>
              ) : wa === "CHECKING" ? (
                <div className="space-y-2"><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-5/6" /><Skeleton className="h-3 w-2/3" /></div>
              ) : wa === "NO_EXTENSION" ? (
                <>
                  <PhoneSetup push={push} />
                  {(push.state === "unsupported" || push.state === "not-configured") && notifPerm === "default" && (
                    <button className="btn-secondary mt-2 w-full" onClick={enableNotifications}>🔔 Turn on alerts while this page is open</button>
                  )}
                  <p className="mt-3 text-xs text-slate-500">While WorkPing is open, the alarm rings for {ALARM_SECONDS} seconds at each of the {WARN_COUNT} warnings. Tap anywhere to stop it.</p>
                </>
              ) : (
                <p className="text-sm text-slate-600">
                  <span className="font-semibold text-emerald-700">✓ Alarms are on.</span> At {to12h(sched.startTime)}, {to12h(sched.midTime)} and {to12h(sched.endTime)} you&apos;ll get an alarm and a popup, even on another tab – with {WARN_COUNT} warnings until you send. The alarm rings for {ALARM_SECONDS} seconds, or until you click it away.
                </p>
              )}
              {user.remindersOn !== false && (
                <button className="btn-secondary group mt-3 w-full text-xs" onClick={() => (alarmOn ? stopAlarm() : playAlarm())}>
                  {alarmOn ? <>⏹ Stop alarm</> : <><span className="transition-transform group-hover:scale-125">🔊</span> Test alarm sound</>}
                </button>
              )}
            </div>
          </aside>
        </div>
      </main>
    </>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 fill-current">
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
    </svg>
  );
}

function ProgressRing({ value }: { value: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="7" className="stroke-slate-100" />
      <circle
        cx="32" cy="32" r={r} fill="none" strokeWidth="7" strokeLinecap="round"
        stroke="url(#ring)" strokeDasharray={c} strokeDashoffset={c * (1 - value)}
        className="transition-[stroke-dashoffset] duration-1000 ease-out"
      />
      <defs>
        <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#34d399" /><stop offset="100%" stopColor="#0d9488" /></linearGradient>
      </defs>
    </svg>
  );
}

function WarningBanner({ alert, onWrite, onClose }: { alert: { slot: Slot; n: number; of: number }; onWrite: () => void; onClose: () => void }) {
  const s = SLOTS.find((x) => x.id === alert.slot)!;
  const final = alert.n >= alert.of;
  const tone = final ? "from-red-600 via-rose-600 to-red-700" : alert.n > 1 ? "from-amber-500 via-orange-500 to-amber-600" : "from-emerald-600 via-teal-600 to-emerald-700";
  // A pop-up over the whole page that can't be missed.
  return (
    <div className="fixed inset-0 z-40 grid animate-fade-in place-items-center bg-slate-950/60 px-4 backdrop-blur-md" role="alertdialog" aria-modal="true">
      <div className={`relative w-full max-w-md animate-pop overflow-hidden rounded-3xl bg-gradient-to-br ${tone} p-8 text-center text-white shadow-2xl ${final ? "ring-4 ring-red-400/50" : ""}`}>
        <HeroBg />
        <div className="relative">
          <span className="relative mx-auto grid h-24 w-24 place-items-center">
            <span className="absolute inset-0 animate-ping rounded-full bg-white/25" />
            <span className="absolute inset-2 rounded-full bg-white/15" />
            <span className="relative animate-wiggle text-5xl">{final ? "🚨" : alert.n > 1 ? "⚠️" : "🔔"}</span>
          </span>
          <p className="mt-5 text-xs font-bold uppercase tracking-[0.2em] text-white/80">
            {final ? `Last reminder · ${alert.n} of ${alert.of}` : `Warning ${alert.n} of ${alert.of}`}
          </p>
          <div className="mx-auto mt-2 flex w-32 gap-1.5">
            {Array.from({ length: alert.of }).map((_, i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${i < alert.n ? "bg-white" : "bg-white/25"}`} />
            ))}
          </div>
          <p className="mt-4 text-2xl font-extrabold leading-tight">
            {final ? `Your ${s.label.toLowerCase()} is still not sent!` : alert.n > 1 ? `Your ${s.label.toLowerCase()} is overdue` : `Time for your ${s.label.toLowerCase()}`}
          </p>
          <p className="mt-2 text-white/85">{s.prompt}</p>
          <button onClick={onWrite} className="btn mt-7 w-full bg-white py-3.5 text-base text-slate-900 shadow-xl hover:bg-white/90">✍️ Write it now</button>
          <button onClick={onClose} className="mt-3 text-sm text-white/80 underline-offset-2 transition hover:text-white hover:underline">Remind me later</button>
        </div>
      </div>
    </div>
  );
}

function Stepper({ index }: { index: number }) {
  const steps = ["Write", "Review", "Sent"];
  return (
    <ol className="flex items-center gap-2 text-xs font-semibold">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          <span className={`grid h-6 w-6 place-items-center rounded-full transition-all duration-500 ${i < index ? "scale-100 bg-emerald-600 text-white" : i === index ? "scale-110 bg-emerald-100 text-emerald-700 ring-2 ring-emerald-500" : "bg-slate-100 text-slate-400"}`}>
            {i < index ? "✓" : i + 1}
          </span>
          <span className={`transition-colors duration-500 ${i <= index ? "text-slate-700" : "text-slate-400"}`}>{s}</span>
          {i < steps.length - 1 && (
            <span className="h-0.5 w-5 overflow-hidden rounded-full bg-slate-200">
              <span className={`block h-full bg-emerald-500 transition-[width] duration-500 ${i < index ? "w-full" : "w-0"}`} />
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

type SlotState = "sent" | "scheduled" | "open" | "due" | "upcoming" | "missed";

function SlotPill({ state }: { state: SlotState }) {
  const map = {
    sent: ["Sent", "bg-emerald-100 text-emerald-700"],
    open: ["Open now", "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-300"],
    due: ["Due now", "bg-amber-100 text-amber-700 animate-pulse"],
    scheduled: ["Scheduled", "bg-indigo-100 text-indigo-700"],
    upcoming: ["Locked", "bg-slate-100 text-slate-500"],
    missed: ["Missed", "bg-red-100 text-red-700"],
  } as const;
  const [text, cls] = map[state];
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors duration-500 ${cls}`}>{text}</span>;
}

function WaBadge({ state }: { state: WaState }) {
  const map: Record<WaState, [string, string]> = {
    CHECKING: ["Checking WhatsApp…", "bg-white/15 text-white ring-1 ring-white/20"],
    NO_EXTENSION: ["Extension not installed", "bg-red-500/90 text-white"],
    NOT_OPEN: ["WhatsApp opens when you send", "bg-white/15 text-white ring-1 ring-white/20"],
    LOADING: ["WhatsApp Web loading…", "bg-amber-400/90 text-amber-950"],
    NOT_LOGGED_IN: ["WhatsApp Web: please log in", "bg-red-500/90 text-white"],
    LOGGED_IN: ["WhatsApp Web connected", "bg-white text-emerald-700 shadow-lg shadow-emerald-950/20"],
  };
  // Phones never have the extension: they send through the WhatsApp app instead, so don't show it as an error.
  const [text, cls] =
    state === "NO_EXTENSION" && isMobile()
      ? [isAndroid() ? "Sends to WhatsApp automatically" : "Sends via the WhatsApp app", "bg-white/15 text-white ring-1 ring-white/20"]
      : map[state];
  return (
    <span key={state} className={`inline-flex animate-scale-in items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold backdrop-blur ${cls}`}>
      {state === "CHECKING" || state === "LOADING" ? (
        <Spinner className="h-3 w-3" light={state === "CHECKING"} />
      ) : (
        <span className="relative flex h-2 w-2">
          {state === "LOGGED_IN" && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />}
          <span className={`relative inline-flex h-2 w-2 rounded-full ${state === "LOGGED_IN" ? "bg-emerald-500" : state === "NOT_OPEN" ? "bg-white/70" : "bg-current"}`} />
        </span>
      )}
      {text}
    </span>
  );
}
