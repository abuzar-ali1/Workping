"use client";
// Auto mid-day / end-of-day reports from the morning tasks (My Report page):
//  - AutoTasksSwitch: the employee's on/off switch and send times (side column)
//  - TaskCheck: "tick what's done" before the auto report goes out (main column)
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/http";
import { Spinner } from "@/components/ui";

type SlotInfo = { id: string; status: string; at: string | null; sentAt: string | null; ticked: boolean; done: number[]; message: string };
type TasksData = { allowed: boolean; on: boolean; midAt: string; endAt: string; today: { tasks: { label: string; extra: boolean }[]; mid: SlotInfo; end: SlotInfo } | null };

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** Loads /api/tasks; reloads when `refresh` changes (e.g. after a report is sent). */
export function useTasks(refresh: string) {
  const [data, setData] = useState<TasksData | null>(null);
  const load = useCallback(async () => {
    // One retry: a refresh that fails (e.g. a network blip) would otherwise leave the list out of date.
    for (let i = 0; i < 2; i++) {
      const r = await apiFetch("/api/tasks").catch(() => null);
      if (r?.ok) return setData(await r.json());
      await new Promise((ok) => setTimeout(ok, 1500));
    }
  }, []);
  useEffect(() => { load(); }, [load, refresh]);
  // Keep it current while the page stays open (auto reports switched on by the admin, a report sent by itself…).
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === "visible") load(); };
    const timer = setInterval(onFocus, 60_000);
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onFocus); window.removeEventListener("focus", onFocus); };
  }, [load]);
  return { data, load };
}

export function AutoTasksSwitch({ data, reload, onChanged }: { data: TasksData | null; reload: () => Promise<void>; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mid, setMid] = useState("");
  const [end, setEnd] = useState("");
  useEffect(() => { if (data) { setMid(data.midAt); setEnd(data.endAt); } }, [data]);

  async function save(body: object) {
    setBusy(true);
    setError("");
    const r = await apiFetch("/api/tasks", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (!r || !r.ok) setError((await r?.json().catch(() => ({})))?.error || "Could not save.");
    await reload();
    onChanged();
    setBusy(false);
  }

  if (!data || !data.allowed) return null; // the admin gives auto reports to chosen employees only
  return (
    <div className="card animate-fade-up p-5 [animation-delay:400ms]">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Auto reports from my tasks</h3>
        <button
          role="switch"
          aria-checked={data.on}
          aria-label="Auto mid-day and end-of-day reports on or off"
          onClick={() => save({ on: !data.on })}
          disabled={busy}
          className="flex items-center gap-2 text-xs font-semibold text-slate-600 disabled:opacity-60"
        >
          {busy ? <Spinner className="h-3 w-3" /> : data.on ? "On" : "Off"}
          <span className={`relative h-6 w-11 rounded-full transition-colors ${data.on ? "bg-emerald-500" : "bg-slate-300"}`}>
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${data.on ? "left-[22px]" : "left-0.5"}`} />
          </span>
        </button>
      </div>
      <p className="text-sm text-slate-600">
        {data.on
          ? "After you send your morning report, WorkPing sends your mid-day and end-of-day reports by itself, made from your morning tasks."
          : "Turn on to send your mid-day and end-of-day reports by themselves, made from the tasks in your morning report."}
      </p>
      {data.on && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold text-slate-600">
              ☀️ Mid-day at
              <input type="time" className="input mt-1 py-1.5" value={mid} disabled={busy} onChange={(e) => setMid(e.target.value)} onBlur={() => mid && mid !== data.midAt && save({ midAt: mid })} />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              🌙 End of day at
              <input type="time" className="input mt-1 py-1.5" value={end} disabled={busy} onChange={(e) => setEnd(e.target.value)} onBlur={() => end && end !== data.endAt && save({ endAt: end })} />
            </label>
          </div>
          <ul className="mt-3 space-y-1 text-xs text-slate-500">
            <li>• Mid-day: tick what&apos;s done and send (you get a reminder 15 min before). Not ticked in time? All tasks go as in progress.</li>
            <li>• End of day: all of today&apos;s tasks go as done.</li>
            <li>• Extra work from your boss? Add it to the list any time.</li>
            <li>• It&apos;s sent by the WorkPing Chrome extension: keep Chrome open on your work computer with WhatsApp Web logged in.</li>
          </ul>
        </>
      )}
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}

export function TaskCheck({ data, reload, canSendNow, onSendNow }: { data: TasksData | null; reload: () => Promise<void>; canSendNow: boolean; onSendNow: (reportId: string) => void }) {
  const today = data?.today;
  const slot: "MID" | "END" | null = !today ? null : today.mid.status === "SCHEDULED" ? "MID" : today.end.status === "SCHEDULED" ? "END" : null;
  const info = slot && today ? (slot === "MID" ? today.mid : today.end) : null;
  const [ticked, setTicked] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [showText, setShowText] = useState(false);
  const [extra, setExtra] = useState("");
  const [adding, setAdding] = useState(false);
  const infoKey = info ? `${slot}-${info.done.join(",")}` : "";
  useEffect(() => { if (info) setTicked(info.done); }, [infoKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!today || !slot || !info) return null;

  // Mid-day: save the ticks (done ones go up as Completed, the rest down as In progress). With sendNow it opens ready to send.
  async function save(sendNow: boolean) {
    setSaving(true);
    setMsg(null);
    const r = await apiFetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slot, done: ticked }) }).catch(() => null);
    setSaving(false);
    if (!r || !r.ok) return setMsg({ text: (await r?.json().catch(() => ({})))?.error || "Could not save.", ok: false });
    await reload();
    if (sendNow && info?.id) return onSendNow(info.id);
    setMsg({ text: `Saved. It goes out by itself${info?.at ? ` at ${clock(info.at)}` : ""}.`, ok: true });
  }

  // A task given during the day (by the boss / a head). The AI makes it clear; at the end of the day it goes as done.
  async function changeExtra(body: { add: string } | { remove: number }) {
    setAdding(true);
    setMsg(null);
    const r = await apiFetch("/api/tasks", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setAdding(false);
    if (!r || !r.ok) return setMsg({ text: (await r?.json().catch(() => ({})))?.error || "Could not save.", ok: false });
    if ("add" in body) setExtra("");
    else setTicked((x) => x.filter((y) => y !== body.remove).map((y) => (y > body.remove ? y - 1 : y))); // keep unsaved ticks on the right tasks
    setMsg({ text: "add" in body ? "Added. It's in your reports now." : "Removed.", ok: true });
    await reload();
  }

  return (
    <section id="tasks" className="card mb-5 animate-fade-up scroll-mt-24 p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">{slot === "MID" ? "📝 Mid-day – which tasks are done?" : "🌙 End of day – all tasks done"}</h2>
          <p className="text-sm text-slate-500">
            {slot === "MID" ? (
              <>Tick what&apos;s done and send. Done tasks go on top as <b>Completed</b>, the rest below as <b>In progress</b>. It goes out by itself{info.at ? <> at <b>{clock(info.at)}</b></> : null}{!info.ticked && " – not ticked by then: all as in progress"}.</>
            ) : (
              <>Your end-of-day report goes out by itself{info.at ? <> at <b>{clock(info.at)}</b></> : null} with all of today&apos;s tasks as done.</>
            )}
          </p>
        </div>
        {slot === "MID" && <span className="shrink-0 rounded-full bg-indigo-100 px-3 py-1 text-sm font-semibold text-indigo-700">{ticked.length}/{today.tasks.length} done</span>}
      </div>
      <ul className="space-y-2">
        {today.tasks.map((t, i) => {
          const on = slot === "END" || ticked.includes(i);
          return (
            <li key={i}>
              <label className={`flex items-center gap-3 rounded-xl border p-3 transition ${slot === "MID" ? "cursor-pointer" : ""} ${on ? "border-emerald-300 bg-emerald-50" : "border-amber-200 bg-amber-50/40 hover:bg-amber-50"}`}>
                {slot === "MID" ? (
                  <input type="checkbox" className="h-5 w-5 shrink-0 cursor-pointer accent-emerald-600" checked={on} onChange={(e) => setTicked((x) => (e.target.checked ? [...x, i] : x.filter((y) => y !== i)))} />
                ) : (
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-emerald-600 text-xs text-white">✓</span>
                )}
                <span className="flex-1 text-sm font-medium">
                  {t.extra && <span className="mr-1.5 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-700">EXTRA</span>}
                  {t.label}
                </span>
                {today.tasks.length > 1 && (
                  <button
                    type="button"
                    title="Not doing this today? Remove it from the reports"
                    aria-label={`Remove "${t.label}" from today's reports`}
                    className="shrink-0 rounded px-1 text-xs font-semibold text-slate-400 hover:bg-red-50 hover:text-red-600"
                    disabled={adding}
                    onClick={(e) => { e.preventDefault(); if (confirm(`Remove "${t.label}" from today's reports?\n\nUse this for a task you won't do today. It won't be in your mid-day or end-of-day report.`)) changeExtra({ remove: i }); }}
                  >
                    ✕
                  </button>
                )}
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${on ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{on ? "✓ Done" : "⏳ In progress"}</span>
              </label>
            </li>
          );
        })}
      </ul>
      {today.tasks.length > 1 && <p className="mt-2 text-xs text-slate-500">Not doing a task today? Press ✕ next to it and it&apos;s taken out of your reports.</p>}
      <div className="mt-3 rounded-xl border border-dashed border-violet-300 bg-violet-50/40 p-3">
        <label className="text-sm font-semibold text-violet-900" htmlFor="extra-task">➕ Extra work given today (by your boss or a head)</label>
        <div className="mt-2 flex gap-2">
          <input
            id="extra-task"
            className="input flex-1"
            placeholder="e.g. Sir ne ABC ki quotation banane ko kaha"
            value={extra}
            disabled={adding}
            onChange={(e) => setExtra(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && extra.trim()) { e.preventDefault(); changeExtra({ add: extra }); } }}
          />
          <button type="button" className="btn-secondary shrink-0" disabled={adding || !extra.trim()} onClick={() => changeExtra({ add: extra })}>{adding ? <Spinner /> : "+ Add"}</button>
        </div>
        <p className="mt-1.5 text-xs text-slate-500">The AI writes it clearly and adds it to your {slot === "MID" ? "mid-day" : "end-of-day"} report{slot === "MID" ? " (tick it if it's already done)" : ""}. At the end of the day it goes as done with the rest.</p>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {slot === "MID" && (
          <>
            {canSendNow && <button className="btn-primary" disabled={saving} onClick={() => save(true)}>{saving ? <><Spinner /> Saving…</> : "Send mid-day report now"}</button>}
            <button className={canSendNow ? "btn-secondary" : "btn-primary"} disabled={saving} onClick={() => save(false)}>{info.ticked ? "Save changes" : "Save"}{info.at ? ` (sends at ${clock(info.at)})` : ""}</button>
          </>
        )}
        <button type="button" className="text-sm font-semibold text-slate-600 hover:underline" onClick={() => setShowText((x) => !x)}>{showText ? "Hide" : "See"} the report that will go</button>
        {slot === "MID" && info.ticked && !msg && <span className="text-sm text-emerald-700">✓ Ticked by you</span>}
        {msg && <span className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</span>}
      </div>
      {showText && <pre className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 font-sans text-sm text-slate-700">{info.message}</pre>}
    </section>
  );
}
