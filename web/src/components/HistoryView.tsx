"use client";
import { apiFetch } from "@/lib/http";
import { useCallback, useEffect, useState } from "react";
import { AnimatedNumber, Skeleton, Spinner } from "@/components/ui";

type Slot = "START" | "MID" | "END";
type Rep = {
  id: string; slot: Slot; status: string; rawText: string; polishedText: string; finalMessage: string;
  groupName: string; error: string; createdAt: string; sentAt: string | null; scheduledFor: string | null; attempts: number;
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
  const [firstNew, setFirstNew] = useState(0); // index of the first card of the latest page, so only new cards animate in

  const load = useCallback(async (before?: string) => {
    setLoading(true);
    const q = new URLSearchParams({ days: "14" });
    if (userId) q.set("userId", userId);
    if (before) q.set("before", before);
    const r = await apiFetch(`/api/history?${q}`).catch(() => null);
    const data = r ? await r.json().catch(() => ({})) : {};
    setLoading(false);
    if (!r || !r.ok) return setErr(data.error || "Could not load the history.");
    setErr("");
    setDays((d) => {
      setFirstNew(before ? d.length : 0);
      return before ? [...d, ...data.days] : data.days;
    });
    setNext(data.nextBefore);
  }, [userId]);

  useEffect(() => {
    setDays([]);
    setOpen(null);
    load();
  }, [load]);

  const full = days.filter((d) => d.sent === 3).length;
  const totalSent = days.reduce((n, d) => n + d.sent, 0);
  const rate = days.length ? Math.round((totalSent / (days.length * 3)) * 100) : 0;

  if (loading && days.length === 0) return <HistorySkeleton />;

  return (
    <div className="space-y-4">
      {days.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat i={0} label="Days shown" value={days.length} icon="📅" />
          <Stat i={1} label="Complete days (3/3)" value={full} icon="🏆" />
          <Stat i={2} label="Reports sent" value={totalSent} suffix={`/${days.length * 3}`} icon="📨" />
          <Stat i={3} label="Send rate" value={rate} suffix="%" icon="📈" bar={rate} />
        </div>
      )}

      {err && (
        <div className="card flex animate-shake items-center justify-between gap-3 border-red-200 p-4">
          <p className="text-sm text-red-700">{err}</p>
          <button className="btn-secondary py-1.5 text-xs" onClick={() => load()}>↻ Retry</button>
        </div>
      )}
      {!loading && !err && days.length === 0 && (
        <div className="card flex animate-fade-up flex-col items-center p-10 text-center">
          <span className="grid h-16 w-16 animate-float place-items-center rounded-full bg-emerald-50 text-3xl">📭</span>
          <p className="mt-3 font-semibold">No reports yet</p>
          <p className="text-sm text-slate-500">Sent reports will show up here, day by day.</p>
        </div>
      )}

      {days.map((d, idx) => (
        <article
          key={d.day}
          style={{ "--i": Math.max(0, idx - firstNew) } as React.CSSProperties}
          className="card card-hover stagger animate-fade-up overflow-hidden"
        >
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white px-5 py-3">
            <h3 className="font-bold text-slate-900">
              {prettyDay(d.day)}
              {d.isToday && <span className="ml-2 rounded-full bg-gradient-to-r from-emerald-500 to-teal-600 px-2 py-0.5 text-xs font-semibold text-white shadow-sm">Today</span>}
            </h3>
            <div className="flex items-center gap-2.5">
              <span className="flex gap-1">
                {[0, 1, 2].map((n) => (
                  <span key={n} className={`h-1.5 w-5 rounded-full ${n < d.sent ? (d.sent === 3 ? "bg-emerald-500" : "bg-amber-400") : "bg-slate-200"}`} />
                ))}
              </span>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${d.sent === 3 ? "bg-emerald-100 text-emerald-700" : d.sent === 0 ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>
                {d.sent}/3 sent
              </span>
            </div>
          </header>
          <div className="grid divide-y divide-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {SLOTS.map((s) => {
              const r = d.slots[s.id];
              const key = `${d.day}-${s.id}`;
              const isOpen = open === key;
              return (
                <div key={s.id} className="p-4 transition-colors duration-300 hover:bg-slate-50/60">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-700">{s.emoji} {s.label}</span>
                    <Pill r={r} />
                  </div>
                  {r ? (
                    <>
                      <p className={`whitespace-pre-wrap text-sm text-slate-600 ${isOpen ? "" : "line-clamp-3"}`}>{r.polishedText || r.rawText}</p>
                      <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
                        <span>
                          {r.status === "SENT" ? `Sent ${time(r.sentAt)}${lateBy(r) ? ` (scheduled for ${time(r.scheduledFor)})` : ""}` : r.status === "SCHEDULED" ? `Will send ${time(r.scheduledFor)}` : `Written ${time(r.createdAt)}`}
                          {r.attempts > 1 && ` · ${r.attempts} tries`}
                        </span>
                        <button className="font-semibold text-emerald-700 transition hover:text-emerald-900" onClick={() => setOpen(isOpen ? null : key)}>
                          {isOpen ? "Less ▴" : "Full report ▾"}
                        </button>
                      </div>
                      {isOpen && (
                        <div className="mt-3 animate-slide-down space-y-2 overflow-hidden rounded-xl bg-slate-50 p-3 text-xs text-slate-600 ring-1 ring-slate-100">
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
          <button className="btn-secondary min-w-44" onClick={() => load(next)} disabled={loading}>
            {loading ? <><Spinner className="h-4 w-4" light={false} /> Loading…</> : "Load older days ↓"}
          </button>
        </div>
      )}
      {days.length > 0 && !next && <p className="pt-2 text-center text-xs text-slate-400">Reports are kept for the last 30 days. Older ones are deleted automatically.</p>}
    </div>
  );
}

function HistorySkeleton() {
  return (
    <div className="animate-fade-in space-y-4" aria-busy="true">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card space-y-2 p-4"><Skeleton className="h-7 w-14" /><Skeleton className="h-3 w-24" /></div>
        ))}
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="card overflow-hidden">
          <div className="flex justify-between border-b border-slate-100 px-5 py-3.5"><Skeleton className="h-5 w-56" /><Skeleton className="h-5 w-16 rounded-full" /></div>
          <div className="grid gap-4 p-4 sm:grid-cols-3">
            {[0, 1, 2].map((j) => (
              <div key={j} className="space-y-2"><Skeleton className="h-4 w-24" /><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-4/5" /></div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Stat({ label, value, suffix = "", icon, i, bar }: { label: string; value: number; suffix?: string; icon: string; i: number; bar?: number }) {
  return (
    <div style={{ "--i": i } as React.CSSProperties} className="card card-hover stagger animate-fade-up p-4">
      <div className="flex items-start justify-between">
        <p className="text-2xl font-extrabold tabular-nums text-slate-900"><AnimatedNumber value={value} />{suffix && <span className="text-base font-semibold text-slate-400">{suffix}</span>}</p>
        <span className="text-xl">{icon}</span>
      </div>
      <p className="text-xs text-slate-500">{label}</p>
      {bar !== undefined && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-500 transition-[width] duration-1000 ease-out" style={{ width: `${bar}%` }} />
        </div>
      )}
    </div>
  );
}

function Pill({ r }: { r: Rep | null }) {
  if (!r) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">—</span>;
  if (r.status === "SENT") return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">Sent</span>;
  if (r.status === "SCHEDULED") return <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-700">Scheduled</span>;
  if (r.status === "FAILED") return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">Failed</span>;
  return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">Pending</span>;
}

/** Minutes a scheduled report went out after its time (e.g. the internet was down), or 0. */
function lateBy(r: { sentAt: string | null; scheduledFor: string | null }) {
  if (!r.sentAt || !r.scheduledFor) return 0;
  const m = Math.round((Date.parse(r.sentAt) - Date.parse(r.scheduledFor)) / 60000);
  return m >= 2 ? m : 0;
}
