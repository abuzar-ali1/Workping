"use client";
// The daily office checklist: the form (for the person it's assigned to) and the 30-day history
// (shown to that person and to admins). Server side: src/lib/checklist.ts, /api/checklist, /api/admin/checklist.
import { useState } from "react";
import { apiFetch } from "@/lib/http";
import { Spinner } from "@/components/ui";

export type ChecklistResult = { item: string; ok: boolean; note: string };
export type ChecklistDay = { day: string; results: ChecklistResult[]; note: string; at: string };

/** Today, then every day that has a saved checklist (newest first). Days nobody saved are left out. */
function shownDays(today: string, history: ChecklistDay[]) {
  return [...new Set([today, ...history.map((h) => h.day)])].sort().reverse();
}

function dayLabel(day: string, today: string) {
  if (day === today) return "Today";
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** Today's list: tick what's done (unticked = not done / not available), then Save. Can be saved again until the day ends. */
export function ChecklistForm({ items, saved, onDone }: { items: string[]; saved?: ChecklistDay; onDone: () => void }) {
  const [checked, setChecked] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(items.map((i) => [i, saved?.results.find((r) => r.item === i)?.ok ?? false])),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const done = items.filter((i) => checked[i]).length;
  const allOn = done === items.length;

  async function save() {
    setBusy(true);
    setError("");
    const r = await apiFetch("/api/checklist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ results: items.map((item) => ({ item, ok: !!checked[item] })) }),
    });
    setBusy(false);
    if (!r.ok) return setError((await r.json().catch(() => ({}))).error || "Could not save the checklist.");
    onDone();
  }

  return (
    <section className="card p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">📋 Today&apos;s office checklist</h2>
          <p className="text-sm text-slate-500">Tick everything that is clean / working. Leave it unticked if it&apos;s not working — it&apos;s saved as a red ✗.</p>
        </div>
        <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold ${allOn ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>{done}/{items.length}</span>
      </div>
      <ul className="space-y-2">
        {items.map((item) => {
          const on = !!checked[item];
          return (
            <li key={item}>
              <label className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 transition ${on ? "border-emerald-300 bg-emerald-50" : "border-red-200 bg-red-50/40 hover:bg-red-50"}`}>
                <input
                  type="checkbox"
                  className="h-6 w-6 shrink-0 cursor-pointer accent-emerald-600"
                  checked={on}
                  onChange={(e) => setChecked((c) => ({ ...c, [item]: e.target.checked }))}
                />
                <span className={`flex-1 font-medium ${on ? "text-emerald-900" : ""}`}>{item}</span>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${on ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700"}`}>{on ? "✓ OK" : "✗ Not OK"}</span>
              </label>
            </li>
          );
        })}
      </ul>
      <button type="button" className="mt-3 text-sm font-semibold text-emerald-700 hover:underline" onClick={() => setChecked(Object.fromEntries(items.map((i) => [i, !allOn])))}>
        {allOn ? "Untick all" : "Tick all"}
      </button>
      {error && <p key={error} className="mt-3 animate-shake rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex justify-end">
        <button className="btn-primary w-full px-6 py-3 text-base sm:w-auto" onClick={save} disabled={busy}>
          {busy ? <><Spinner /> Saving…</> : saved ? "Save changes" : "Save checklist"}
        </button>
      </div>
      <p className="mt-2 text-right text-xs text-slate-400">
        {saved ? `Saved at ${time(saved.at)}. You can change it until the end of today.` : "You can change it again until the end of today."}
      </p>
    </section>
  );
}

/** A box to add one more thing to check. onAdd returns an error message, or "" when it worked. */
export function AddChecklistItem({ onAdd, label = "Add something to check" }: { onAdd: (item: string) => Promise<string>; label?: string }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Not a <form>: on the admin page it sits inside the Save form, and forms can't be nested.
  async function add() {
    if (!text.trim() || busy) return;
    setBusy(true);
    const err = await onAdd(text.trim());
    setBusy(false);
    setError(err);
    if (!err) setText("");
  }
  return (
    <div>
      <label className="label">{label}</label>
      <div className="flex gap-2">
        <input
          className="input"
          maxLength={80}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }}
          placeholder="e.g. Fridge clean"
        />
        <button type="button" className="btn-secondary shrink-0" onClick={() => void add()} disabled={busy || !text.trim()}>{busy ? <Spinner light={false} /> : "+ Add"}</button>
      </div>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}

/** Today and each saved day (what was not done in red). */
export function ChecklistHistory({ history, today }: { history: ChecklistDay[]; today: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const byDay = new Map(history.map((h) => [h.day, h]));
  return (
    <section className="card p-5">
      <h2 className="text-lg font-bold">🗓️ Checklist history</h2>
      <p className="mb-4 text-sm text-slate-500">Every day it was saved (kept for 30 days). Tap a day to see every item.</p>
      <ul className="divide-y divide-slate-100">
        {shownDays(today, history).map((day) => {
          const h = byDay.get(day);
          const bad = h ? h.results.filter((r) => !r.ok) : [];
          const isOpen = open === day;
          return (
            <li key={day} className="py-2.5">
              <button className="flex w-full items-center justify-between gap-3 text-left" onClick={() => h && setOpen(isOpen ? null : day)} disabled={!h}>
                <span className="font-semibold">{dayLabel(day, today)}</span>
                {!h ? (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500">Not saved yet</span>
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
