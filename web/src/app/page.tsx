"use client";
import { apiFetch } from "@/lib/http";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Header from "@/components/Header";
import { checkWhatsApp, pingExtension, reportDone, sendViaExtension } from "@/lib/extension";
import { playAlarm, unlockAudio, useWebReminders, WARN_COUNT } from "@/lib/alarm";
import { nowInZone, openSlot, slotWindows, to12h, toMinutes, type ScheduleTimes } from "@/lib/time";

type Slot = "START" | "MID" | "END";
type User = { id: string; name: string; email: string; role: string; groupName: string };
type Report = { id: string; slot: Slot; status: string; error: string; finalMessage: string; createdAt: string; sentAt: string | null };
type WaState = "CHECKING" | "NO_EXTENSION" | "NOT_OPEN" | "LOADING" | "NOT_LOGGED_IN" | "LOGGED_IN";
type Step = "write" | "polishing" | "preview" | "sending" | "done";

const SLOTS: { id: Slot; label: string; short: string; emoji: string; key: "startTime" | "midTime" | "endTime"; prompt: string }[] = [
  { id: "START", label: "Morning report", short: "Morning", emoji: "🌅", key: "startTime", prompt: "What will you work on today?" },
  { id: "MID", label: "Mid-day report", short: "Mid-day", emoji: "☀️", key: "midTime", prompt: "What have you done so far today?" },
  { id: "END", label: "End-of-day report", short: "End of day", emoji: "🌙", key: "endTime", prompt: "What did you complete today?" },
];
const DEFAULT_SCHEDULE: ScheduleTimes = {
  timezone: "Asia/Karachi", startTime: "09:30", midTime: "13:30", endTime: "17:30", midOpen: "13:00", endOpen: "16:00", dayClose: "23:00",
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
  const [wa, setWa] = useState<WaState>("CHECKING");
  const [loadError, setLoadError] = useState("");
  const [alert, setAlert] = useState<{ slot: Slot; n: number; of: number } | null>(
    warnParam > 0 && paramSlot && ["START", "MID", "END"].includes(paramSlot) ? { slot: paramSlot as Slot, n: warnParam, of: warnOf } : null
  );
  const [clock, tick] = useState(0); // bumps every 30 s so times and open/closed windows stay current
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">("default");

  const sched = schedule ?? DEFAULT_SCHEDULE;
  // Only the report whose time window is open right now can be written (null = all closed, e.g. at night).
  const activeSlot: Slot | null = openSlot(sched);
  const [workingSlot, setWorkingSlot] = useState<Slot | null>(activeSlot);

  const loadReports = useCallback(async () => {
    const r = await apiFetch("/api/reports");
    if (!r.ok) return;
    const list: Report[] = (await r.json()).reports;
    setReports(list);
    // Let the extension know which reports are already sent, so it doesn't keep warning.
    reportDone([...new Set(list.filter((x) => x.status === "SENT").map((x) => x.slot))]);
  }, []);

  const refreshWa = useCallback(async () => {
    if (!(await pingExtension())) return setWa("NO_EXTENSION");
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

  // Warning opened by the extension: play a matching sound in this window too (it is focused now).
  useEffect(() => {
    if (warnParam > 1) playAlarm(Math.min(warnParam, 3));
  }, [warnParam]);

  const sentToday = useCallback((s: Slot) => reports.some((r) => r.slot === s && r.status === "SENT"), [reports]);

  // Fallback reminders in this tab when the Chrome extension is not installed.
  useWebReminders({
    enabled: wa === "NO_EXTENSION" && !!user,
    schedule,
    isSent: sentToday,
    onWarn: (s, n) => {
      setAlert({ slot: s, n, of: WARN_COUNT });
    },
  });

  // When a window closes (e.g. at 1:00 PM), drop the half-finished report of the closed one.
  useEffect(() => {
    if (activeSlot === workingSlot) return;
    if (workingSlot && (polished || pendingId || step === "preview")) {
      setError(`The ${SLOTS.find((x) => x.id === workingSlot)!.label.toLowerCase()} window has closed, so it can no longer be sent.`);
      setPolished("");
      setPendingId(null);
      setStep("write");
    }
    setWorkingSlot(activeSlot);
  }, [activeSlot, workingSlot, polished, pendingId, step]);

  async function polish() {
    if (!activeSlot) return;
    setError("");
    setStep("polishing");
    const r = await apiFetch("/api/polish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: raw, slot: activeSlot }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      setError(data.error || "Could not polish the text.");
      setStep("write");
      return;
    }
    setPolished(data.polished);
    setStep("preview");
  }

  async function deliver(id: string, message: string, groupName: string, autoSend: boolean) {
    const result = await sendViaExtension({ groupName, message, autoSend });
    if (result.ok) {
      await apiFetch(`/api/reports/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "SENT" }),
      });
      if (activeSlot) reportDone([activeSlot]);
      if (alert?.slot === activeSlot) setAlert(null);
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
    if (!user || !activeSlot) return;
    setError("");
    setNotice("");
    setStep("sending");
    if (pendingId) {
      // Retry the same report so the history doesn't fill with duplicates.
      return deliver(pendingId, pendingMessage, user.groupName, pendingAuto);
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
    await deliver(data.id, data.message, data.groupName, data.autoSend);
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
      const state: SlotState =
        best?.status === "SENT" ? "sent" : minutes >= w.close ? "missed" : minutes < w.open ? "upcoming" : minutes >= at ? "due" : "open";
      return {
        ...s, time: sched[s.key], opensAt: to12h(w.openAt), closesAt: to12h(w.closeAt),
        state, sentAt: best?.sentAt, opensIn: w.open - minutes, closesIn: w.close - minutes,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sched, reports, clock]);

  if (loadError)
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <div className="card p-6">
          <p className="mb-4 text-sm text-red-700">{loadError}</p>
          <button className="btn-primary" onClick={() => location.reload()}>Try again</button>
        </div>
      </div>
    );
  if (!user)
    return (
      <div className="grid min-h-screen place-items-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-600" />
      </div>
    );

  const doneCount = timeline.filter((t) => t.state === "sent").length;
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: sched.timezone, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const today = new Intl.DateTimeFormat("en-GB", { timeZone: sched.timezone, weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const current = timeline.find((s) => s.id === activeSlot);
  const nextOpen = timeline.find((t) => t.state === "upcoming");
  const busy = step === "polishing" || step === "sending";
  const stepIndex = step === "write" || step === "polishing" ? 0 : step === "preview" || step === "sending" ? 1 : 2;

  return (
    <>
      <Header name={user.name} isAdmin={user.role === "ADMIN"} active="report" />

      {/* Hero */}
      <div className="bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-600 pb-20 pt-8 text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-end justify-between gap-4 px-4">
          <div>
            <p className="text-sm font-medium text-emerald-100">{today}</p>
            <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{greeting}, {user.name.split(" ")[0]} 👋</h1>
            <p className="mt-1 text-emerald-100">
              {doneCount === 3 ? "All 3 reports sent today. Great work!" : `${doneCount} of 3 reports sent today`}
            </p>
          </div>
          <WaBadge state={wa} />
        </div>
      </div>

      <main className="mx-auto -mt-14 max-w-5xl space-y-5 px-4 pb-10">
        {alert && alert.slot === activeSlot && !sentToday(alert.slot) && <WarningBanner alert={alert} onWrite={() => { setAlert(null); document.getElementById("raw")?.focus(); }} onClose={() => setAlert(null)} />}

        {/* Timeline */}
        <section className="grid gap-3 sm:grid-cols-3">
          {timeline.map((t) => {
            const selected = t.id === activeSlot;
            return (
              <div
                key={t.id}
                className={`relative overflow-hidden rounded-2xl border p-4 shadow-sm ${selected ? "border-emerald-500 bg-white ring-2 ring-emerald-500/30" : t.state === "sent" ? "border-slate-200 bg-white" : "border-slate-200 bg-slate-50 text-slate-500"}`}
              >
                <div className="flex items-start justify-between">
                  <span className="text-2xl">{t.emoji}</span>
                  <SlotPill state={t.state} />
                </div>
                <p className="mt-2 font-semibold text-slate-900">{t.label}</p>
                <p className="text-sm text-slate-500">🕒 {t.opensAt} – {t.closesAt}</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  {t.state === "sent" && t.sentAt && <>Sent at {new Date(t.sentAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</>}
                  {t.state === "upcoming" && <>Opens in {fmtGap(t.opensIn)}</>}
                  {(t.state === "open" || t.state === "due") && <>Open now · closes in {fmtGap(t.closesIn)}</>}
                  {t.state === "missed" && <>Closed – not sent</>}
                </p>
                <span className={`absolute inset-x-0 bottom-0 h-1 ${t.state === "sent" ? "bg-emerald-500" : t.state === "due" || t.state === "open" ? "bg-amber-400" : t.state === "missed" ? "bg-red-400" : "bg-slate-200"}`} />
              </div>
            );
          })}
        </section>

        <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
          {/* Composer */}
          {!current ? (
            <section className="card grid h-fit place-items-center self-start p-10 text-center">
              <span className="text-5xl">🌙</span>
              <h2 className="mt-3 text-lg font-bold">Reports are closed right now</h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500">
                {nextOpen ? <>The {nextOpen.label.toLowerCase()} opens at <b>{nextOpen.opensAt}</b>.</> : <>The morning report opens at <b>{to12h(sched.startTime)}</b> on the next work day.</>}
              </p>
              <ul className="mt-5 space-y-1 text-sm text-slate-600">
                {timeline.map((t) => <li key={t.id}>{t.emoji} {t.label}: <b>{t.opensAt} – {t.closesAt}</b></li>)}
              </ul>
              {error && <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            </section>
          ) : (
          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-lg font-bold">{current.emoji} {current.label}</h2>
                <p className="text-sm text-slate-500">{current.prompt} <span className="text-slate-400">· open until {current.closesAt}</span></p>
              </div>
              <Stepper index={stepIndex} />
            </div>

            <div className="p-5">
              {!user.groupName && (
                <p className="mb-4 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">No WhatsApp group is set for you yet. Ask your admin to set it.</p>
              )}
              {sentToday(current.id) && step === "write" && (
                <p className="mb-4 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">✓ You already sent this report today. You can send an update if you want.</p>
              )}

              <label className="label" htmlFor="raw">Write in your own words – any language is fine</label>
              <textarea
                id="raw"
                className="input min-h-40 resize-y text-[15px] leading-relaxed"
                placeholder="e.g. aaj client ki website ka login page fix kiya, then meeting with design team about new banner"
                value={raw}
                onChange={(e) => { setRaw(e.target.value); if (step !== "write") { setStep("write"); setPendingId(null); } }}
                disabled={busy}
              />

              {(step === "write" || step === "polishing" || step === "done") && (
                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-400">{raw.trim().length > 0 && `${raw.trim().length} characters`}</span>
                  <button className="btn-primary px-5" onClick={polish} disabled={raw.trim().length < 3 || step === "polishing" || !user.groupName}>
                    {step === "polishing" ? <><Spinner /> AI is polishing…</> : "✨ Polish with AI"}
                  </button>
                </div>
              )}

              {(step === "preview" || step === "sending") && (
                <div className="mt-5">
                  <label className="label" htmlFor="polished">Polished report – check it and edit if needed</label>
                  <div className="rounded-2xl bg-[#e7f3ee] p-3">
                    <textarea
                      id="polished"
                      className="input min-h-40 resize-y border-transparent bg-white text-[15px] leading-relaxed shadow-sm"
                      value={polished}
                      onChange={(e) => { setPolished(e.target.value); setPendingId(null); }}
                      disabled={step === "sending"}
                    />
                  </div>
                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <button className="btn-secondary" onClick={polish} disabled={step === "sending"}>↻ Polish again</button>
                    {pendingId && <button className="btn-secondary" onClick={() => copyText(pendingMessage)}>Copy text</button>}
                    <button className="btn-primary px-5" onClick={send} disabled={step === "sending" || !polished.trim()}>
                      {step === "sending" ? <><Spinner /> Sending via WhatsApp…</> : pendingId ? "Try again" : <>Send to “{user.groupName}” →</>}
                    </button>
                  </div>
                </div>
              )}

              {error && <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              {notice && (
                <p className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm font-medium text-emerald-800">
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-emerald-600 text-xs text-white">✓</span> {notice}
                </p>
              )}
            </div>
          </section>
          )}

          {/* Side panel */}
          <aside className="space-y-5">
            <div className="card p-5">
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Today&apos;s progress</h3>
              <div className="mb-3 h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(doneCount / 3) * 100}%` }} />
              </div>
              <ul className="space-y-2 text-sm">
                {timeline.map((t) => (
                  <li key={t.id} className="flex items-center justify-between">
                    <span className="text-slate-700">{t.emoji} {t.short}</span>
                    <SlotPill state={t.state} />
                  </li>
                ))}
              </ul>
              <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                Sends to <b className="text-slate-700">{user.groupName || "not set"}</b>
              </p>
            </div>

            <div className="card p-5">
              <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Reminders</h3>
              {wa === "NO_EXTENSION" ? (
                <>
                  <p className="text-sm text-slate-600">
                    Install the WorkPing Chrome extension for alarms that pop up over any tab. Until then, alarms work only while this tab is open.
                  </p>
                  <a href="/setup" className="btn-primary mt-3 w-full">Install the extension →</a>
                  {notifPerm === "default" && (
                    <button className="btn-primary mt-3 w-full" onClick={enableNotifications}>🔔 Turn on desktop alerts</button>
                  )}
                  {notifPerm === "denied" && <p className="mt-2 text-xs text-red-600">Notifications are blocked for this site. Allow them in Chrome&apos;s site settings.</p>}
                  {notifPerm === "granted" && <p className="mt-2 text-xs font-medium text-emerald-700">✓ Desktop alerts are on</p>}
                </>
              ) : (
                <p className="text-sm text-slate-600">
                  <span className="font-medium text-emerald-700">✓ Alarms are on.</span> At {to12h(sched.startTime)}, {to12h(sched.midTime)} and {to12h(sched.endTime)} you&apos;ll get an alarm and a popup, even on another tab – with {WARN_COUNT} warnings until you send.
                </p>
              )}
              <button className="btn-secondary mt-3 w-full text-xs" onClick={() => playAlarm(1)}>▶ Test alarm sound</button>
            </div>
          </aside>
        </div>
      </main>
    </>
  );
}

function WarningBanner({ alert, onWrite, onClose }: { alert: { slot: Slot; n: number; of: number }; onWrite: () => void; onClose: () => void }) {
  const s = SLOTS.find((x) => x.id === alert.slot)!;
  const final = alert.n >= alert.of;
  const tone = final
    ? "from-red-600 to-rose-600 animate-[pulse_1.6s_ease-in-out_infinite]"
    : alert.n > 1
      ? "from-amber-500 to-orange-500"
      : "from-emerald-600 to-teal-600";
  // A pop-up over the whole page that can't be missed.
  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-slate-900/60 px-4 backdrop-blur-sm" role="alertdialog" aria-modal="true">
      <div className={`w-full max-w-md overflow-hidden rounded-3xl bg-gradient-to-br ${tone} p-7 text-center text-white shadow-2xl`}>
        <span className="mx-auto grid h-20 w-20 animate-bounce place-items-center rounded-full bg-white/20 text-4xl">{final ? "🚨" : alert.n > 1 ? "⚠️" : "🔔"}</span>
        <p className="mt-4 text-xs font-bold uppercase tracking-widest text-white/80">
          {final ? `Final warning · ${alert.n} of ${alert.of}` : `Warning ${alert.n} of ${alert.of}`}
        </p>
        <p className="mt-1 text-2xl font-bold">
          {final ? `Your ${s.label.toLowerCase()} is still not sent!` : alert.n > 1 ? `Your ${s.label.toLowerCase()} is overdue` : `Time for your ${s.label.toLowerCase()}`}
        </p>
        <p className="mt-2 text-white/85">{s.prompt}</p>
        <button onClick={onWrite} className="btn mt-6 w-full bg-white py-3 text-base text-slate-900 hover:bg-white/90">✍️ Write it now</button>
        <button onClick={onClose} className="mt-3 text-sm text-white/80 underline-offset-2 hover:underline">Remind me later</button>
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
          <span className={`grid h-6 w-6 place-items-center rounded-full ${i < index ? "bg-emerald-600 text-white" : i === index ? "bg-emerald-100 text-emerald-700 ring-2 ring-emerald-500" : "bg-slate-100 text-slate-400"}`}>
            {i < index ? "✓" : i + 1}
          </span>
          <span className={i <= index ? "text-slate-700" : "text-slate-400"}>{s}</span>
          {i < steps.length - 1 && <span className="h-px w-4 bg-slate-200" />}
        </li>
      ))}
    </ol>
  );
}

function Spinner() {
  return <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />;
}

type SlotState = "sent" | "open" | "due" | "upcoming" | "missed";

function SlotPill({ state }: { state: SlotState }) {
  const map = {
    sent: ["Sent", "bg-emerald-100 text-emerald-700"],
    open: ["Open now", "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-300"],
    due: ["Due now", "bg-amber-100 text-amber-700"],
    upcoming: ["Locked", "bg-slate-100 text-slate-500"],
    missed: ["Missed", "bg-red-100 text-red-700"],
  } as const;
  const [text, cls] = map[state];
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${cls}`}>{text}</span>;
}

function WaBadge({ state }: { state: WaState }) {
  const map: Record<WaState, [string, string]> = {
    CHECKING: ["Checking WhatsApp…", "bg-white/15 text-white"],
    NO_EXTENSION: ["Extension not installed", "bg-red-500/90 text-white"],
    NOT_OPEN: ["WhatsApp opens when you send", "bg-white/15 text-white"],
    LOADING: ["WhatsApp Web loading…", "bg-amber-400/90 text-amber-950"],
    NOT_LOGGED_IN: ["WhatsApp Web: please log in", "bg-red-500/90 text-white"],
    LOGGED_IN: ["WhatsApp Web connected", "bg-white text-emerald-700"],
  };
  const [text, cls] = map[state];
  return (
    <span className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold backdrop-blur ${cls}`}>
      <span className={`h-2 w-2 rounded-full ${state === "LOGGED_IN" ? "bg-emerald-500" : state === "CHECKING" || state === "NOT_OPEN" ? "bg-white/70" : "bg-current"}`} />
      {text}
    </span>
  );
}
