"use client";
// The daily office checklist: the form (for the person it's assigned to) and the 30-day history
// (shown to that person and to admins). Server side: src/lib/checklist.ts, /api/checklist, /api/admin/checklist.
import { useState } from "react";
import { apiFetch } from "@/lib/http";
import { Spinner } from "@/components/ui";

export type ChecklistResult = { item: string; ok: boolean; note: string };
export type ChecklistDay = { day: string; results: ChecklistResult[]; note: string; at: string };

/** The 30 days up to today (YYYY-MM-DD), newest first. */
function last30(today: string) {
  const [y, m, d] = today.split("-").map(Number);
  return Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(y, m - 1, d - i)).toISOString().slice(0, 10));
}

function dayLabel(day: string, today: string) {
  if (day === today) return "Today";
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** Today's list: tap ✓ or ✗ for each thing, add a note for anything not OK, then Submit (once a day). */
export function ChecklistForm({ items, onDone }: { items: string[]; onDone: () => void }) {
  const [answers, setAnswers] = useState<Record<string, { ok: boolean; note: string }>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const answered = items.filter((i) => answers[i]).length;
  const set = (item: string, ok: boolean) => setAnswers((a) => ({ ...a, [item]: { ok, note: a[item]?.note ?? "" } }));

  async function submit() {
    const missing = items.filter((i) => !answers[i]);
    if (missing.length) return setError(`Please tick ✓ or ✗ for: ${missing.join(", ")}.`);
    setBusy(true);
    setError("");
    const r = await apiFetch("/api/checklist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ results: items.map((item) => ({ item, ...answers[item] })), note }),
    });
    setBusy(false);
    if (!r.ok) return setError((await r.json().catch(() => ({}))).error || "Could not submit the checklist.");
    onDone();
  }

  return (
    <section className="card p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">📋 Today&apos;s office checklist</h2>
          <p className="text-sm text-slate-500">Tap ✓ if it&apos;s done / OK, ✗ if it&apos;s not done or not available.</p>
        </div>
        <span className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-700">{answered}/{items.length}</span>
      </div>
      <ul className="space-y-2">
        {items.map((item) => {
          const a = answers[item];
          return (
            <li key={item} className={`rounded-xl border p-3 transition ${a ? (a.ok ? "border-emerald-200 bg-emerald-50/60" : "border-red-200 bg-red-50/60") : "border-slate-200"}`}>
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium">{item}</span>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => set(item, true)}
                    className={`h-10 w-12 rounded-lg border text-lg font-bold transition ${a?.ok === true ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 text-emerald-700 hover:bg-emerald-50"}`}
                    aria-label={`${item}: done`}
                  >✓</button>
                  <button
                    type="button"
                    onClick={() => set(item, false)}
                    className={`h-10 w-12 rounded-lg border text-lg font-bold transition ${a?.ok === false ? "border-red-600 bg-red-600 text-white" : "border-slate-300 text-red-600 hover:bg-red-50"}`}
                    aria-label={`${item}: not done`}
                  >✗</button>
                </div>
              </div>
              {a?.ok === false && (
                <input
                  className="input mt-2 animate-fade-in"
                  placeholder="What's wrong? (optional, e.g. no water bottle left)"
                  maxLength={300}
                  value={a.note}
                  onChange={(e) => setAnswers((x) => ({ ...x, [item]: { ok: false, note: e.target.value } }))}
                />
              )}
            </li>
          );
        })}
      </ul>
      <label className="label mt-4">Anything else? (optional)</label>
      <textarea className="input min-h-20" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Need new cleaning supplies" />
      {error && <p key={error} className="mt-3 animate-shake rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex justify-end">
        <button className="btn-primary w-full px-6 py-3 text-base sm:w-auto" onClick={submit} disabled={busy}>
          {busy ? <><Spinner /> Submitting…</> : "Submit checklist"}
        </button>
      </div>
      <p className="mt-2 text-right text-xs text-slate-400">It can be submitted once a day and can&apos;t be changed afterwards.</p>
    </section>
  );
}

/** The last 30 days: each day's result (what was not OK in red), or "Not submitted". */
export function ChecklistHistory({ history, today }: { history: ChecklistDay[]; today: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const byDay = new Map(history.map((h) => [h.day, h]));
  return (
    <section className="card p-5">
      <h2 className="text-lg font-bold">🗓️ Last 30 days</h2>
      <p className="mb-4 text-sm text-slate-500">Tap a day to see every item.</p>
      <ul className="divide-y divide-slate-100">
        {last30(today).map((day) => {
          const h = byDay.get(day);
          const bad = h ? h.results.filter((r) => !r.ok) : [];
          const isOpen = open === day;
          return (
            <li key={day} className="py-2.5">
              <button className="flex w-full items-center justify-between gap-3 text-left" onClick={() => h && setOpen(isOpen ? null : day)} disabled={!h}>
                <span className="font-semibold">{dayLabel(day, today)}</span>
                {!h ? (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500">Not submitted</span>
                ) : bad.length === 0 ? (
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">✓ All OK · {time(h.at)}</span>
                ) : (
                  <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">✗ {bad.length} not OK · {time(h.at)}</span>
                )}
              </button>
              {h && bad.length > 0 && !isOpen && (
                <p className="mt-1 text-sm text-red-700">{bad.map((b) => b.item + (b.note ? ` (${b.note})` : "")).join(" · ")}</p>
              )}
              {h && isOpen && (
                <ul className="mt-2 animate-fade-in space-y-1 rounded-xl bg-slate-50 p-3 text-sm">
                  {h.results.map((r) => (
                    <li key={r.item} className={r.ok ? "text-emerald-800" : "text-red-700"}>
                      {r.ok ? "✓" : "✗"} {r.item}{r.note ? ` – ${r.note}` : ""}
                    </li>
                  ))}
                  {h.note && <li className="pt-1 text-slate-600">📝 {h.note}</li>}
                </ul>
              )}
              {h && h.note && !isOpen && <p className="mt-1 text-sm text-slate-500">📝 {h.note}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
