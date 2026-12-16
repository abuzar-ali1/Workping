"use client";
import { apiFetch } from "@/lib/http";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import HistoryView from "@/components/HistoryView";
import { AppNotices } from "@/components/AppExtras";
import { AddChecklistItem, ChecklistHistory, type ChecklistDay } from "@/components/Checklist";
import { AnimatedNumber, HeroBg, PageSkeleton, Skeleton, Spinner } from "@/components/ui";

type User = { id: string; name: string; email: string; role: string; groupName: string; active: boolean; checklist?: boolean; autoReports?: boolean };
type R = { status: string; finalMessage: string; sentAt: string | null; error: string; scheduledFor?: string | null } | null;
type Row = { id: string; name: string; START: R; MID: R; END: R };
type Settings = {
  companyName: string; timezone: string; startTime: string; midTime: string; endTime: string;
  midOpen: string; endOpen: string; dayClose: string; groupName: string; autoSend: boolean;
};
type Tab = "board" | "history" | "checklist" | "people" | "settings";

const TABS: { id: Tab; label: string; short: string; icon: string }[] = [
  { id: "board", label: "Today's reports", short: "Today", icon: "📊" },
  { id: "history", label: "History", short: "History", icon: "🗂️" },
  { id: "checklist", label: "Checklist", short: "Checklist", icon: "📋" },
  { id: "people", label: "Employees", short: "People", icon: "👥" },
  { id: "settings", label: "Settings", short: "Settings", icon: "⚙️" },
];

const initials = (name: string) => name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

export default function AdminPage() {
  const router = useRouter();
  const [me, setMe] = useState<User | null>(null);
  const [tab, setTab] = useState<Tab>("board");
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    (async () => {
      const r = await apiFetch("/api/me");
      if (r.status === 401) return router.replace("/login");
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return setLoadError(data.error || "Could not load the page.");
      const u = data.user as User;
      if (u.role !== "ADMIN") return router.replace("/");
      setMe(u);
      // /admin?tab=checklist opens that tab (links from the Checklist page).
      const t = new URLSearchParams(location.search).get("tab");
      if (TABS.some((x) => x.id === t)) setTab(t as Tab);
    })();
  }, [router]);

  if (loadError) return <ErrorBox message={loadError} />;
  if (!me) return <PageSkeleton aside={false} cards={4} />;

  const idx = TABS.findIndex((t) => t.id === tab);

  return (
    <>
      <Header name={me.name} isAdmin checklist={me.checklist} active="admin" />
      <div className="hero pb-20 pt-8">
        <HeroBg />
        <div className="relative mx-auto max-w-5xl px-4">
          <p className="animate-fade-up text-sm font-medium text-emerald-100/90">Admin</p>
          <h1 className="mt-1 animate-fade-up text-2xl font-extrabold tracking-tight [animation-delay:80ms] sm:text-4xl">Team dashboard</h1>
          <p className="mt-1.5 animate-fade-up text-emerald-100 [animation-delay:160ms]">See who has reported, manage employees and set report times.</p>
        </div>
      </div>
      <main className="relative mx-auto -mt-14 max-w-5xl px-4 pb-10">
        <AppNotices />
        <div className="mb-5 animate-fade-up [animation-delay:200ms]">
          <div className="relative grid w-full grid-cols-5 md:inline-grid md:w-auto rounded-2xl bg-white/95 p-1.5 shadow-lg shadow-emerald-950/10 ring-1 ring-slate-200 backdrop-blur">
            <span
              className="absolute inset-y-1.5 left-1.5 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-700 shadow-md transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ width: `calc((100% - 0.75rem) / ${TABS.length})`, transform: `translateX(${idx * 100}%)` }}
            />
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`relative z-10 flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-1.5 py-2 text-xs font-semibold sm:text-sm md:px-5 transition-colors duration-300 sm:px-5 ${tab === t.id ? "text-white" : "text-slate-600 hover:text-slate-900"}`}
              >
                <span className="hidden sm:inline">{t.icon}</span> <span className="md:hidden">{t.short}</span><span className="hidden md:inline">{t.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div key={tab} className="animate-fade-up">
          {tab === "board" && <Board />}
          {tab === "history" && <AdminHistory />}
          {tab === "checklist" && <AdminChecklist />}
          {tab === "people" && <People meId={me.id} />}
          {tab === "settings" && <SettingsForm />}
        </div>
      </main>
    </>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div className="mx-auto max-w-lg px-4 py-16">
      <div className="card animate-pop p-8 text-center">
        <span className="text-4xl">😕</span>
        <p className="mb-5 mt-3 text-sm text-red-700">{message}</p>
        <button className="btn-primary" onClick={() => location.reload()}>↻ Try again</button>
      </div>
    </div>
  );
}

function Flash({ msg, ok }: { msg: string; ok: boolean }) {
  return (
    <p key={msg} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm ${ok ? "animate-pop border border-emerald-200 bg-emerald-50 text-emerald-800" : "animate-shake border border-red-200 bg-red-50 text-red-700"}`}>
      {ok ? <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-xs text-white">✓</span> : <span>⚠️</span>} {msg}
    </p>
  );
}

function Board() {
  const [day, setDay] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [group, setGroup] = useState("");
  const [range, setRange] = useState<{ oldest: string; today: string } | null>(null);

  const load = useCallback(async (d?: string) => {
    setLoading(true);
    const r = await apiFetch(`/api/admin/board${d ? `?day=${d}` : ""}`).catch(() => null);
    const data = r ? await r.json().catch(() => ({})) : {};
    setLoading(false);
    if (!r || !r.ok) return setErr(data.error || "Could not load reports.");
    setErr("");
    setDay(data.day);
    setRows(data.rows);
    setGroup(data.groupName || "");
    setRange({ oldest: data.oldest, today: data.today });
  }, []);
  useEffect(() => { load(); }, [load]);

  const cell = (r: R, key: string) => {
    const cls = r?.status === "SENT" ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200" : r?.status === "FAILED" ? "bg-red-100 text-red-700 hover:bg-red-200" : r?.status === "SCHEDULED" ? "bg-indigo-100 text-indigo-700 hover:bg-indigo-200" : r ? "bg-amber-100 text-amber-700 hover:bg-amber-200" : "bg-slate-100 text-slate-400";
    const hm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const late = r?.status === "SENT" && r.sentAt && r.scheduledFor && Date.parse(r.sentAt) - Date.parse(r.scheduledFor) >= 2 * 60000;
    const label = r?.status === "SENT" ? `✓ ${r.sentAt ? hm(r.sentAt) : "Sent"}${late ? ` (⏰ ${hm(r.scheduledFor!)})` : ""}` : r?.status === "FAILED" ? "Failed" : r?.status === "SCHEDULED" ? `⏰ ${r.scheduledFor ? new Date(r.scheduledFor).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "Scheduled"}` : r ? "Pending" : "Missing";
    return (
      <button disabled={!r} onClick={() => setOpen(open === key ? null : key)} className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${cls} ${open === key ? "ring-2 ring-emerald-500 ring-offset-1" : ""}`}>
        {label}
      </button>
    );
  };

  const list = rows ?? [];
  const all = list.flatMap((row) => (["START", "MID", "END"] as const).map((s) => ({ key: `${row.id}-${s}`, r: row[s], name: row.name, s })));
  const opened = all.find((x) => x.key === open);
  const sent = all.filter((x) => x.r?.status === "SENT").length;
  const failed = all.filter((x) => x.r?.status === "FAILED").length;
  const complete = list.filter((row) => row.START?.status === "SENT" && row.MID?.status === "SENT" && row.END?.status === "SENT").length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["👥", "Employees", list.length, ""],
          ["📨", "Reports sent", sent, `/${list.length * 3}`],
          ["🏆", "All 3 sent", complete, ""],
          ["⚠️", "Failed", failed, ""],
        ].map(([icon, label, value, suffix], i) => (
          <div key={label as string} style={{ "--i": i } as React.CSSProperties} className="card card-hover stagger animate-fade-up p-4">
            {rows === null ? (
              <div className="space-y-2"><Skeleton className="h-7 w-12" /><Skeleton className="h-3 w-20" /></div>
            ) : (
              <>
                <div className="flex items-start justify-between">
                  <p className="text-2xl font-extrabold tabular-nums"><AnimatedNumber value={value as number} /><span className="text-base font-semibold text-slate-400">{suffix}</span></p>
                  <span className="text-xl">{icon}</span>
                </div>
                <p className="text-xs text-slate-500">{label}</p>
              </>
            )}
          </div>
        ))}
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold">Reports</h2>
            <p className="text-xs text-slate-500">💬 All reports go to <b className="text-slate-700">{group || "no group set – add it in Settings"}</b></p>
          </div>
          <div className="flex items-center gap-2">
            <input type="date" className="input w-auto py-2" min={range?.oldest} max={range?.today} title="Reports are kept for the last 30 days" value={day} onChange={(e) => { setDay(e.target.value); setOpen(null); load(e.target.value); }} />
            <button className="btn-secondary py-2" onClick={() => load(day)} disabled={loading}>
              <span className={loading ? "animate-spin" : ""}>↻</span> Refresh
            </button>
          </div>
        </div>
        {err && <div className="p-4"><Flash msg={err} ok={false} /></div>}
        {rows === null ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-4">
                <Skeleton className="h-9 w-9 rounded-full" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="ml-auto h-6 w-16 rounded-full" />
                <Skeleton className="h-6 w-16 rounded-full" />
                <Skeleton className="h-6 w-16 rounded-full" />
              </div>
            ))}
          </div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center p-10 text-center">
            <span className="grid h-16 w-16 animate-float place-items-center rounded-full bg-emerald-50 text-3xl">👋</span>
            <p className="mt-3 font-semibold">No employees yet</p>
            <p className="text-sm text-slate-500">Add them in the Employees tab.</p>
          </div>
        ) : (
          <div className={`overflow-x-auto transition-opacity duration-300 ${loading ? "opacity-50" : ""}`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-left text-xs uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-2.5">Employee</th>
                  <th className="px-3 py-2.5">🌅 Morning</th>
                  <th className="px-3 py-2.5">☀️ Mid-day</th>
                  <th className="px-3 py-2.5">🌙 End</th>
                </tr>
              </thead>
              <tbody>
                {list.map((row, i) => (
                  <tr key={row.id} style={{ "--i": i } as React.CSSProperties} className="stagger animate-fade-in border-t border-slate-100 transition-colors hover:bg-emerald-50/40">
                    <td className="px-5 py-3">
                      <span className="flex items-center gap-3 font-semibold">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-emerald-100 to-teal-100 text-xs font-bold text-emerald-800">{initials(row.name)}</span>
                        {row.name}
                      </span>
                    </td>
                    <td className="px-3 py-3">{cell(row.START, `${row.id}-START`)}</td>
                    <td className="px-3 py-3">{cell(row.MID, `${row.id}-MID`)}</td>
                    <td className="px-3 py-3">{cell(row.END, `${row.id}-END`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {opened?.r && (
          <div key={open} className="m-4 mt-0 animate-slide-down overflow-hidden rounded-xl bg-slate-50 p-4 ring-1 ring-slate-100">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{opened.name} · {opened.s === "START" ? "Morning" : opened.s === "MID" ? "Mid-day" : "End of day"}</p>
              <button className="text-xs font-semibold text-slate-500 hover:text-slate-800" onClick={() => setOpen(null)}>Close ✕</button>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-sm">{opened.r.finalMessage}</pre>
            {opened.r.error && <p className="mt-2 text-xs text-red-600">Last error: {opened.r.error}</p>}
          </div>
        )}
      </section>
    </div>
  );
}

function People({ meId }: { meId: string }) {
  const [users, setUsers] = useState<User[] | null>(null);
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "EMPLOYEE", checklist: false, autoReports: false });
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [invite, setInvite] = useState("");
  const [inviteCopied, setInviteCopied] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await apiFetch("/api/admin/users");
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return setMsg({ text: data.error || "Could not load employees.", ok: false });
    setUsers(data.users);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setAdding(true);
    const r = await apiFetch("/api/admin/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    const data = await r.json().catch(() => ({}));
    setAdding(false);
    if (!r.ok) return setMsg({ text: data.error || "Could not add the employee.", ok: false });
    const origin = window.location.origin;
    setInvite(
      [
        `Hi ${form.name.split(" ")[0]}, you now have a WorkPing account for your daily reports.`,
        "",
        `1) Set it up on your work computer (5 min, in Google Chrome): ${origin}/setup`,
        `2) Log in: ${origin}/login`,
        `   Email: ${form.email.trim().toLowerCase()}`,
        `   Password: ${form.password}`,
        "",
        "Please change your password after logging in (click your name → Change password).",
      ].join("\n")
    );
    setInviteCopied(false);
    setForm({ name: "", email: "", password: "", role: "EMPLOYEE", checklist: false, autoReports: false });
    setMsg({ text: `Added ${data.user.name}. Send them the invite message.`, ok: true });
    load();
  }

  async function patch(id: string, body: object) {
    setBusyId(id);
    const r = await apiFetch(`/api/admin/users/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { setBusyId(null); return setMsg({ text: data.error || "Could not save.", ok: false }); }
    setMsg({ text: "Saved", ok: true });
    await load();
    setBusyId(null);
  }

  async function remove(u: User) {
    if (!confirm(`Delete ${u.name} and all their reports? This cannot be undone.`)) return;
    setBusyId(u.id);
    const r = await apiFetch(`/api/admin/users/${u.id}`, { method: "DELETE" });
    if (!r.ok) { setBusyId(null); return setMsg({ text: (await r.json().catch(() => ({}))).error || "Could not delete.", ok: false }); }
    setMsg({ text: `Deleted ${u.name}`, ok: true });
    await load();
    setBusyId(null);
  }

  async function resetPassword(u: User) {
    const pw = prompt(`New password for ${u.name} (at least 8 characters):`);
    if (pw) patch(u.id, { password: pw });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <section className="card p-5">
        <h2 className="mb-4 flex items-center justify-between text-lg font-bold">
          Employees
          {users && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">{users.length}</span>}
        </h2>
        {msg && <div className="mb-3"><Flash msg={msg.text} ok={msg.ok} /></div>}
        {users === null ? (
          <div className="space-y-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="h-10 w-10 rounded-full" />
                <div className="flex-1 space-y-2"><Skeleton className="h-4 w-36" /><Skeleton className="h-3 w-48" /></div>
                <Skeleton className="h-7 w-24 rounded-lg" />
              </div>
            ))}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {users.map((u, i) => (
              <li
                key={u.id}
                style={{ "--i": i } as React.CSSProperties}
                className={`stagger flex animate-fade-up flex-wrap items-center justify-between gap-3 py-3.5 transition-opacity duration-300 ${busyId === u.id ? "opacity-50" : ""} ${!u.active ? "opacity-70" : ""}`}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-xs font-bold ${u.role === "ADMIN" ? "bg-slate-900 text-white" : "bg-gradient-to-br from-emerald-100 to-teal-100 text-emerald-800"}`}>
                    {busyId === u.id ? <Spinner className="h-4 w-4" light={u.role === "ADMIN"} /> : initials(u.name)}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {u.name} {u.role === "ADMIN" && <span className="ml-1 rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-white">ADMIN</span>}
                      {!u.active && <span className="ml-1 rounded bg-slate-200 px-1.5 py-0.5 text-[10px]">DISABLED</span>}
                    </p>
                    <p className="truncate text-xs text-slate-500">{u.email}</p>
                    <p className="mt-1 text-xs font-medium text-slate-500">
                      {u.role === "ADMIN" ? "Can see and manage everything" : "Sees only their own reports"}
                      {u.role !== "ADMIN" && u.checklist && <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">📋 CHECKLIST</span>}
                      {u.role !== "ADMIN" && u.autoReports && <span className="ml-1.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">🤖 AUTO REPORTS</span>}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {u.role !== "ADMIN" && (
                    <button
                      className={`px-3 py-1.5 text-xs ${u.checklist ? "btn-primary" : "btn-secondary"}`}
                      disabled={busyId === u.id}
                      onClick={() => patch(u.id, { checklist: !u.checklist })}
                      title={u.checklist ? "Take away checklist access" : "Give checklist access"}
                    >
                      📋 Checklist: {u.checklist ? "On" : "Off"}
                    </button>
                  )}
                  {u.role !== "ADMIN" && (
                    <button
                      className={`px-3 py-1.5 text-xs ${u.autoReports ? "btn-primary" : "btn-secondary"}`}
                      disabled={busyId === u.id}
                      onClick={() => patch(u.id, { autoReports: !u.autoReports })}
                      title={u.autoReports ? "Take away auto reports" : "Give auto reports"}
                    >
                      🤖 Auto reports: {u.autoReports ? "On" : "Off"}
                    </button>
                  )}
                  <button className="btn-secondary px-3 py-1.5 text-xs" disabled={busyId === u.id} onClick={() => resetPassword(u)}>Reset password</button>
                  {u.id !== meId && (
                    <>
                      <button className="btn-secondary px-3 py-1.5 text-xs" disabled={busyId === u.id} onClick={() => patch(u.id, { active: !u.active })}>{u.active ? "Disable" : "Enable"}</button>
                      <button className="btn-danger px-3 py-1.5 text-xs" disabled={busyId === u.id} onClick={() => remove(u)}>Delete</button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <form onSubmit={add} className="card h-fit p-5 lg:sticky lg:top-20">
        <h2 className="mb-4 text-lg font-bold">➕ Add employee</h2>
        <fieldset disabled={adding}>
          <label className="label">Name</label>
          <input className="input mb-3" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <label className="label">Email (used to log in)</label>
          <input type="email" className="input mb-3" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          <label className="label">Password</label>
          <input className="input mb-3" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} minLength={8} required />
          <label className="label">Role</label>
          <select className="input mb-1" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="EMPLOYEE">Employee</option>
            <option value="ADMIN">Admin</option>
          </select>
          <p className="mb-3 text-xs text-slate-500">Employees see only their own reports. Admins can see everyone and change everything.</p>
          {form.role === "EMPLOYEE" && (
            <label className={`mb-4 flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm ${form.checklist ? "border-emerald-400 bg-emerald-50" : "border-slate-200"}`}>
              <input type="checkbox" className="mt-0.5 h-5 w-5 accent-emerald-600" checked={form.checklist} onChange={(e) => setForm({ ...form, checklist: e.target.checked })} />
              <span><b>📋 Office checklist</b><br /><span className="text-xs text-slate-500">This person can fill in the daily office checklist, add things to it and see its history.</span></span>
            </label>
          )}
          {form.role === "EMPLOYEE" && (
            <label className={`-mt-2 mb-4 flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm ${form.autoReports ? "border-indigo-400 bg-indigo-50" : "border-slate-200"}`}>
              <input type="checkbox" className="mt-0.5 h-5 w-5 accent-indigo-600" checked={form.autoReports} onChange={(e) => setForm({ ...form, autoReports: e.target.checked })} />
              <span><b>🤖 Auto reports</b><br /><span className="text-xs text-slate-500">Mid-day and end-of-day reports go out by themselves from the morning tasks. They can still turn it off on My Report.</span></span>
            </label>
          )}
          <button className="btn-primary w-full">{adding ? <><Spinner /> Adding…</> : "Add employee"}</button>
        </fieldset>
        {invite && (
          <div className="mt-4 animate-slide-down overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
            <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700">{invite}</pre>
            <div className="mt-2 flex gap-2">
              <button type="button" className="btn-primary py-1.5 text-xs" onClick={async () => { await navigator.clipboard.writeText(invite); setInviteCopied(true); }}>
                {inviteCopied ? "Copied ✓" : "📋 Copy invite message"}
              </button>
              <button type="button" className="btn-secondary py-1.5 text-xs" onClick={() => setInvite("")}>Hide</button>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">Send it to them privately (e.g. a direct WhatsApp message), not in the group.</p>
          </div>
        )}
      </form>
    </div>
  );
}

function SettingsForm() {
  const [s, setS] = useState<Settings | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    (async () => {
      const r = await apiFetch("/api/admin/settings");
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return setMsg({ text: d.error || "Could not load settings.", ok: false });
      setS(d.settings);
    })();
  }, []);
  if (!s)
    return msg ? <Flash msg={msg.text} ok={false} /> : (
      <div className="card max-w-2xl space-y-4 p-5" aria-busy="true">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-10 w-36 rounded-xl" />
      </div>
    );

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    const r = await apiFetch("/api/admin/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) });
    const data = await r.json().catch(() => ({}));
    setSaving(false);
    setMsg(r.ok ? { text: "Saved. Employees' reminders update within 30 minutes (or when Chrome restarts).", ok: true } : { text: data.error || "Could not save.", ok: false });
  }

  return (
    <form onSubmit={save} className="card max-w-2xl p-5">
      <h2 className="mb-4 text-lg font-bold">Settings</h2>
      <fieldset disabled={saving}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Company name</label>
            <input className="input" value={s.companyName} onChange={(e) => setS({ ...s, companyName: e.target.value })} />
          </div>
          <div>
            <label className="label">Time zone</label>
            <input className="input" value={s.timezone} onChange={(e) => setS({ ...s, timezone: e.target.value })} placeholder="Asia/Karachi" />
          </div>
        </div>
        <div className="mt-3">
          <label className="label">Team WhatsApp group</label>
          <input className="input" value={s.groupName} onChange={(e) => setS({ ...s, groupName: e.target.value })} placeholder="e.g. Office Attendance" required />
          <p className="mt-1 text-xs text-slate-500">Every employee&apos;s report goes to this one group. Type the name exactly as it is in WhatsApp. Employees can&apos;t change it.</p>
        </div>
        <h3 className="mb-1 mt-5 text-sm font-bold text-slate-800">Report windows</h3>
        <p className="mb-3 text-xs text-slate-500">Each report can only be written and sent inside its own window. Outside it, the report is locked.</p>
        <div className="mb-4 overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr><th className="px-3 py-2">Report</th><th className="px-3 py-2">Opens</th><th className="px-3 py-2">Closes</th><th className="px-3 py-2">🔔 Alarm at</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="transition-colors hover:bg-slate-50/60">
                <td className="px-3 py-2 font-medium">🌅 Morning</td>
                <td className="px-3 py-2"><input type="time" className="input py-1.5" value={s.startTime} onChange={(e) => setS({ ...s, startTime: e.target.value })} /></td>
                <td className="px-3 py-2"><input type="time" className="input py-1.5" value={s.midOpen} onChange={(e) => setS({ ...s, midOpen: e.target.value })} /></td>
                <td className="px-3 py-2 text-xs text-slate-500">at opening</td>
              </tr>
              <tr className="transition-colors hover:bg-slate-50/60">
                <td className="px-3 py-2 font-medium">☀️ Mid-day</td>
                <td className="px-3 py-2 text-xs text-slate-500">when morning closes</td>
                <td className="px-3 py-2"><input type="time" className="input py-1.5" value={s.endOpen} onChange={(e) => setS({ ...s, endOpen: e.target.value })} /></td>
                <td className="px-3 py-2"><input type="time" className="input py-1.5" value={s.midTime} onChange={(e) => setS({ ...s, midTime: e.target.value })} /></td>
              </tr>
              <tr className="transition-colors hover:bg-slate-50/60">
                <td className="px-3 py-2 font-medium">🌙 End of day</td>
                <td className="px-3 py-2 text-xs text-slate-500">when mid-day closes</td>
                <td className="px-3 py-2"><input type="time" className="input py-1.5" value={s.dayClose} onChange={(e) => setS({ ...s, dayClose: e.target.value })} /></td>
                <td className="px-3 py-2"><input type="time" className="input py-1.5" value={s.endTime} onChange={(e) => setS({ ...s, endTime: e.target.value })} /></td>
              </tr>
            </tbody>
          </table>
        </div>
        <label className="mb-4 flex cursor-pointer items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-100 transition hover:bg-slate-100/70">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-emerald-600" checked={s.autoSend} onChange={(e) => setS({ ...s, autoSend: e.target.checked })} />
          <span>
            <b>Send automatically</b>
            <br />
            <span className="text-slate-600">When off, the report is typed into the WhatsApp group and the employee presses Enter themselves (safest for their numbers).</span>
          </span>
        </label>
        <button className="btn-primary min-w-36">{saving ? <><Spinner /> Saving…</> : "Save settings"}</button>
      </fieldset>
      {msg && <div className="mt-3"><Flash msg={msg.text} ok={msg.ok} /></div>}
    </form>
  );
}

function AdminHistory() {
  const [users, setUsers] = useState<User[] | null>(null);
  const [userId, setUserId] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    (async () => {
      const r = await apiFetch("/api/admin/users");
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return setErr(data.error || "Could not load employees.");
      const list = (data.users as User[]).sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === "EMPLOYEE" ? -1 : 1));
      setUsers(list);
      if (list[0]) setUserId(list[0].id);
    })();
  }, []);

  return (
    <section className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="text-lg font-bold">Report history</h2>
          <p className="text-sm text-slate-500">Every employee&apos;s reports, day by day (3 per day).</p>
        </div>
        {users === null ? (
          <Skeleton className="h-10 w-56 rounded-xl" />
        ) : (
          <select className="input w-auto min-w-56" value={userId} onChange={(e) => setUserId(e.target.value)}>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.name}{u.role === "ADMIN" ? " (admin)" : ""}{u.active ? "" : " – inactive"}</option>
            ))}
          </select>
        )}
      </div>
      {err && <Flash msg={err} ok={false} />}
      {userId && <HistoryView key={userId} userId={userId} />}
    </section>
  );
}

/** Admin → Checklist: who does the daily office checklist, what's on it, and each day's result (30 days). */
function AdminChecklist() {
  const [users, setUsers] = useState<User[] | null>(null);
  const [userIds, setUserIds] = useState<string[]>([]);
  const [items, setItems] = useState<string[]>([]);
  const [defaults, setDefaults] = useState<string[]>([]);
  const [viewId, setViewId] = useState("");
  const [view, setView] = useState<{ today: string; history: ChecklistDay[] } | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const [u, c] = await Promise.all([apiFetch("/api/admin/users"), apiFetch("/api/admin/checklist")]);
      const ud = await u.json().catch(() => ({}));
      const cd = await c.json().catch(() => ({}));
      if (!u.ok || !c.ok) return setMsg({ text: ud.error || cd.error || "Could not load the checklist.", ok: false });
      setUsers(ud.users as User[]);
      setUserIds(cd.userIds as string[]);
      setItems(cd.items);
      setDefaults(cd.defaults);
      if (cd.userIds[0]) setViewId(cd.userIds[0]);
    })();
  }, []);

  useEffect(() => {
    if (!viewId) return setView(null);
    let stop = false;
    (async () => {
      const r = await apiFetch(`/api/admin/checklist?userId=${encodeURIComponent(viewId)}`);
      const d = await r.json().catch(() => ({}));
      if (!stop && r.ok) setView({ today: d.today, history: d.history });
    })();
    return () => { stop = true; };
  }, [viewId]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const r = await apiFetch("/api/admin/checklist", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) });
    setBusy(false);
    const d = await r.json().catch(() => ({}));
    setMsg(r.ok ? { text: "Saved the checklist.", ok: true } : { text: d.error || "Could not save.", ok: false });
  }

  if (!users) return msg ? <Flash msg={msg.text} ok={false} /> : <Skeleton className="h-64 w-full rounded-2xl" />;
  const named = (id: string) => users.find((u) => u.id === id)?.name ?? "Removed person";

  return (
    <section className="space-y-4">
      <form onSubmit={save} className="card p-5">
        <h2 className="text-lg font-bold">📋 Daily office checklist</h2>
        <p className="mb-4 text-sm text-slate-500">Only the people with checklist access (and admins) see it.</p>
        <div className="mb-4 rounded-xl bg-slate-50 p-3 text-sm">
          <b>Who has access:</b> {userIds.length ? userIds.map(named).join(", ") : "nobody yet"}
          <p className="mt-1 text-xs text-slate-500">To give or take away access, use <b>📋 Checklist: On / Off</b> on the person in the <b>Employees</b> tab (or tick it when you add a new employee).</p>
        </div>
        <p className="label">Things to check</p>
        <ul className="mb-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
          {items.map((it) => (
            <li key={it} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span>{it}</span>
              <button type="button" className="rounded-lg px-2 py-1 text-red-600 hover:bg-red-50" aria-label={`Remove ${it}`} onClick={() => setItems((x) => x.filter((y) => y !== it))}>✕ Remove</button>
            </li>
          ))}
          {items.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">The list is empty: add something below.</li>}
        </ul>
        <AddChecklistItem
          onAdd={async (item) => {
            if (items.some((x) => x.toLowerCase() === item.toLowerCase())) return "That's already on the list.";
            setItems((x) => [...x, item]);
            return "";
          }}
        />
        <p className="mt-2 text-xs text-slate-500">Press Save below to keep your changes.</p>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="btn-secondary" onClick={() => setItems(defaults)}>Reset to the standard list</button>
          <button className="btn-primary min-w-24" disabled={busy}>{busy ? <><Spinner /> Saving…</> : "Save"}</button>
        </div>
        {msg && <div className="mt-3"><Flash msg={msg.text} ok={msg.ok} /></div>}
      </form>

      <div className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="text-lg font-bold">Checklist history</h2>
          <p className="text-sm text-slate-500">What was OK each day, and what was not working (red ✗).</p>
        </div>
        {userIds.length > 0 && (
          <select className="input w-auto min-w-56" value={viewId} onChange={(e) => setViewId(e.target.value)}>
            {userIds.map((id) => <option key={id} value={id}>{named(id)}</option>)}
          </select>
        )}
      </div>
      {userIds.length === 0 ? (
        <p className="card p-5 text-sm text-slate-500">Nobody has checklist access yet. Turn it on for someone in the Employees tab.</p>
      ) : view ? (
        <ChecklistHistory key={viewId} history={view.history} today={view.today} />
      ) : (
        <Skeleton className="h-64 w-full rounded-2xl" />
      )}
    </section>
  );
}
