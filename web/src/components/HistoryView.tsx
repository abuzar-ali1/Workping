"use client";
import { apiFetch } from "@/lib/http";
import { useCallback, useEffect, useState } from "react";

type Slot = "START" | "MID" | "END";
type Rep = {
  id: string; slot: Slot; status: string; rawText: string; polishedText: string; finalMessage: string;
  groupName: string; error: string; createdAt: string; sentAt: string | null; attempts: number;
};
type Day = { day: string; isToday: boolean; sent: number; slots: Record<Slot, Rep | null> };

const SLOTS: { id: Slot; label: string; emoji: string }[] = [
  { id: "START", label: "Morning", emoji: "🌅" },
  { id: "MID", label: "Mid-day", emoji: "☀️" },
  { id: "END", label: "End of day", emoji: "🌙" },
];

function prettyDay(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");

/** Day-by-day report history of one person (themself, or – for admins – any employee). */
export default function HistoryView({ userId }: { userId?: string }) {
  const [days, setDays] = useState<Day[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async (before?: string) => {
    setLoading(true);
    const q = new URLSearchParams({ days: "14" });
    if (userId) q.set("userId", userId);
    if (before) q.set("before", before);
    const r = await apiFetch(`/api/history?${q}`);
    const data = await r.json().catch(() => ({}));
    setLoading(false);
    if (!r.ok) return setErr(data.error || "Could not load the history.");
    setErr("");
    setDays((d) => (before ? [...d, ...data.days] : data.days));
    setNext(data.nextBefore);
  }, [userId]);

  useEffect(() => {
    setDays([]);
    setOpen(null);
    load();
  }, [load]);

  const full = days.filter((d) => d.sent === 3).length;
  const totalSent = days.reduce((n, d) => n + d.sent, 0);

  return (
    <div className="space-y-4">
      {days.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Days shown" value={days.length} />
          <Stat label="Complete days (3/3)" value={full} />
          <Stat label="Reports sent" value={`${totalSent}/${days.length * 3}`} />
        </div>
      )}

      {err && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      {!loading && !err && days.length === 0 && <p className="card p-6 text-sm text-slate-500">No reports yet.</p>}

      {days.map((d) => (
        <article key={d.day} className="card overflow-hidden">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-5 py-3">
            <h3 className="font-semibold text-slate-900">
              {prettyDay(d.day)}
              {d.isToday && <span className="ml-2 rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">Today</span>}
            </h3>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${d.sent === 3 ? "bg-emerald-100 text-emerald-700" : d.sent === 0 ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>
              {d.sent}/3 sent
            </span>
          </header>
          <div className="grid divide-y divide-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {SLOTS.map((s) => {
              const r = d.slots[s.id];
              const key = `${d.day}-${s.id}`;
              const isOpen = open === key;
              return (
                <div key={s.id} className="p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-700">{s.emoji} {s.label}</span>
                    <Pill r={r} />
                  </div>
                  {r ? (
                    <>
                      <p className={`whitespace-pre-wrap text-sm text-slate-600 ${isOpen ? "" : "line-clamp-3"}`}>{r.polishedText || r.rawText}</p>
                      <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
                        <span>
                          {r.status === "SENT" ? `Sent ${time(r.sentAt)}` : `Written ${time(r.createdAt)}`}
                          {r.attempts > 1 && ` · ${r.attempts} tries`}
                        </span>
                        <button className="font-semibold text-emerald-700 hover:underline" onClick={() => setOpen(isOpen ? null : key)}>
                          {isOpen ? "Less" : "Full report"}
                        </button>
                      </div>
                      {isOpen && (
                        <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                          <p><b>Original words:</b> {r.rawText}</p>
                          <p><b>Sent to:</b> {r.groupName}</p>
                          {r.error && <p className="text-red-600"><b>Last error:</b> {r.error}</p>}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-sm italic text-slate-400">{d.isToday ? "Not sent yet" : "Missed"}</p>
                  )}
                </div>
              );
            })}
          </div>
        </article>
      ))}

      {next && (
        <div className="text-center">
          <button className="btn-secondary" onClick={() => load(next)} disabled={loading}>{loading ? "Loading…" : "Load older days"}</button>
        </div>
      )}
      {loading && days.length === 0 && <p className="p-6 text-center text-sm text-slate-400">Loading history…</p>}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="card p-4">
      <p className="text-2xl font-bold text-slate-900">{value}</p>
      <p className="text-xs text-slate-500">{label}</p>
    </div>
  );
}

function Pill({ r }: { r: Rep | null }) {
  if (!r) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">—</span>;
  if (r.status === "SENT") return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">Sent</span>;
  if (r.status === "FAILED") return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">Failed</span>;
  return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">Pending</span>;
}
