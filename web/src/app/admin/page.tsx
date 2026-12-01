"use client";
import { apiFetch } from "@/lib/http";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import HistoryView from "@/components/HistoryView";

type User = { id: string; name: string; email: string; role: string; groupName: string; active: boolean };
type R = { status: string; finalMessage: string; sentAt: string | null; error: string } | null;
type Row = { id: string; name: string; groupName: string; START: R; MID: R; END: R };
type Settings = {
  companyName: string; timezone: string; startTime: string; midTime: string; endTime: string;
  midOpen: string; endOpen: string; dayClose: string; autoSend: boolean;
};

export default function AdminPage() {
  const router = useRouter();
  const [me, setMe] = useState<User | null>(null);
  const [tab, setTab] = useState<"board" | "history" | "people" | "settings">("board");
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
    })();
  }, [router]);

  if (loadError) return <ErrorBox message={loadError} />;
  if (!me) return <div className="p-8 text-slate-500">Loading…</div>;

  const t = (id: typeof tab, label: string) => (
    <button onClick={() => setTab(id)} className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === id ? "bg-slate-900 text-white" : "bg-white text-slate-700 hover:bg-slate-100"}`}>
      {label}
    </button>
  );

  return (
    <>
      <Header name={me.name} isAdmin active="admin" />
      <main className="mx-auto max-w-5xl px-4 py-6">
        <div className="mb-5 flex gap-2">
          {t("board", "Today's reports")}
          {t("history", "History")}
          {t("people", "Employees")}
          {t("settings", "Settings")}
        </div>
        {tab === "board" && <Board />}
        {tab === "history" && <AdminHistory />}
        {tab === "people" && <People meId={me.id} />}
        {tab === "settings" && <SettingsForm />}
      </main>
    </>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div className="mx-auto max-w-lg px-4 py-16">
      <div className="card p-6">
        <p className="mb-4 text-sm text-red-700">{message}</p>
        <button className="btn-primary" onClick={() => location.reload()}>Try again</button>
      </div>
    </div>
  );
}

function Board() {
  const [day, setDay] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async (d?: string) => {
    const r = await apiFetch(`/api/admin/board${d ? `?day=${d}` : ""}`);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return setErr(data.error || "Could not load reports.");
    setErr("");
    setDay(data.day);
    setRows(data.rows);
  }, []);
  useEffect(() => { load(); }, [load]);

  const cell = (r: R, key: string) => {
    const cls = r?.status === "SENT" ? "bg-emerald-100 text-emerald-700" : r?.status === "FAILED" ? "bg-red-100 text-red-700" : r ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-500";
    const label = r?.status === "SENT" ? `Sent ${r.sentAt ? new Date(r.sentAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}` : r?.status === "FAILED" ? "Failed" : r ? "Pending" : "Missing";
    return (
      <button disabled={!r} onClick={() => setOpen(open === key ? null : key)} className={`rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>
        {label}
      </button>
    );
  };

  const all = rows.flatMap((row) => (["START", "MID", "END"] as const).map((s) => ({ key: `${row.id}-${s}`, r: row[s] })));
  const opened = all.find((x) => x.key === open)?.r;

  return (
    <section className="card p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Reports</h2>
        <div className="flex items-center gap-2">
          <input type="date" className="input w-auto" value={day} onChange={(e) => { setDay(e.target.value); load(e.target.value); }} />
          <button className="btn-secondary" onClick={() => load(day)}>Refresh</button>
        </div>
      </div>
      {err && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">No employees yet. Add them in the Employees tab.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-slate-500">
                <th className="py-2 pr-3">Employee</th>
                <th className="py-2 pr-3">Group</th>
                <th className="py-2 pr-3">🌅 Start</th>
                <th className="py-2 pr-3">☀️ Mid</th>
                <th className="py-2 pr-3">🌙 End</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b last:border-0">
                  <td className="py-2.5 pr-3 font-medium">{row.name}</td>
                  <td className="py-2.5 pr-3 text-slate-600">{row.groupName || "—"}</td>
                  <td className="py-2.5 pr-3">{cell(row.START, `${row.id}-START`)}</td>
                  <td className="py-2.5 pr-3">{cell(row.MID, `${row.id}-MID`)}</td>
                  <td className="py-2.5 pr-3">{cell(row.END, `${row.id}-END`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {opened && (
        <div className="mt-4 rounded-xl bg-slate-50 p-4">
          <pre className="whitespace-pre-wrap font-sans text-sm">{opened.finalMessage}</pre>
          {opened.error && <p className="mt-2 text-xs text-red-600">Last error: {opened.error}</p>}
        </div>
      )}
    </section>
  );
}

function People({ meId }: { meId: string }) {
  const [users, setUsers] = useState<User[]>([]);
  const [form, setForm] = useState({ name: "", email: "", password: "", groupName: "", role: "EMPLOYEE" });
  const [msg, setMsg] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editGroup, setEditGroup] = useState("");
  const [invite, setInvite] = useState("");
  const [inviteCopied, setInviteCopied] = useState(false);

  const load = useCallback(async () => {
    const r = await apiFetch("/api/admin/users");
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return setMsg(data.error || "Could not load employees.");
    setUsers(data.users);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    const r = await apiFetch("/api/admin/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    const data = await r.json();
    if (!r.ok) return setMsg(data.error);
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
    setForm({ name: "", email: "", password: "", groupName: "", role: "EMPLOYEE" });
    setMsg(`Added ${data.user.name}. Send them the invite message below.`);
    load();
  }

  async function patch(id: string, body: object) {
    const r = await apiFetch(`/api/admin/users/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return setMsg(data.error || "Could not save.");
    setMsg("Saved ✓");
    load();
  }

  async function remove(u: User) {
    if (!confirm(`Delete ${u.name} and all their reports? This cannot be undone.`)) return;
    const r = await apiFetch(`/api/admin/users/${u.id}`, { method: "DELETE" });
    if (!r.ok) return setMsg((await r.json().catch(() => ({}))).error || "Could not delete.");
    load();
  }

  async function resetPassword(u: User) {
    const pw = prompt(`New password for ${u.name} (at least 8 characters):`);
    if (pw) patch(u.id, { password: pw });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <section className="card p-5">
        <h2 className="mb-4 text-lg font-bold">Employees</h2>
        {msg && <p className={`mb-3 rounded-lg px-3 py-2 text-sm ${msg.startsWith("Saved") || msg.startsWith("Added") ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg}</p>}
        <ul className="divide-y">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-medium">
                  {u.name} {u.role === "ADMIN" && <span className="ml-1 rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-white">ADMIN</span>}
                  {!u.active && <span className="ml-1 rounded bg-slate-200 px-1.5 py-0.5 text-[10px]">DISABLED</span>}
                </p>
                <p className="text-xs text-slate-500">{u.email}</p>
                {editing === u.id ? (
                  <div className="mt-2 flex gap-2">
                    <input className="input py-1.5" value={editGroup} onChange={(e) => setEditGroup(e.target.value)} placeholder="Exact WhatsApp group name" />
                    <button className="btn-primary py-1.5" onClick={() => { patch(u.id, { groupName: editGroup }); setEditing(null); }}>Save</button>
                  </div>
                ) : (
                  <p className="mt-1 text-sm">Group: <b>{u.groupName || "not set"}</b></p>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => { setEditing(u.id); setEditGroup(u.groupName); }}>Edit group</button>
                <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => resetPassword(u)}>Reset password</button>
                {u.id !== meId && (
                  <>
                    <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => patch(u.id, { active: !u.active })}>{u.active ? "Disable" : "Enable"}</button>
                    <button className="btn-danger px-3 py-1.5 text-xs" onClick={() => remove(u)}>Delete</button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <form onSubmit={add} className="card h-fit p-5">
        <h2 className="mb-4 text-lg font-bold">Add employee</h2>
        <label className="label">Name</label>
        <input className="input mb-3" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <label className="label">Email (used to log in)</label>
        <input type="email" className="input mb-3" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        <label className="label">Password</label>
        <input className="input mb-3" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} minLength={8} required />
        <label className="label">WhatsApp group name</label>
        <input className="input mb-1" value={form.groupName} onChange={(e) => setForm({ ...form, groupName: e.target.value })} placeholder="e.g. Office Attendance" />
        <p className="mb-3 text-xs text-slate-500">Must match the group name in WhatsApp exactly.</p>
        <label className="label">Role</label>
        <select className="input mb-4" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
          <option value="EMPLOYEE">Employee</option>
          <option value="ADMIN">Admin</option>
        </select>
        <button className="btn-primary w-full">Add employee</button>
        {msg && <p className="mt-3 text-sm text-slate-700">{msg}</p>}
        {invite && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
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
  const [msg, setMsg] = useState("");
  useEffect(() => {
    (async () => {
      const r = await apiFetch("/api/admin/settings");
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return setMsg(d.error || "Could not load settings.");
      setS(d.settings);
    })();
  }, []);
  if (!s) return msg ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{msg}</p> : null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = await apiFetch("/api/admin/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) });
    const data = await r.json();
    setMsg(r.ok ? "Saved. Employees' reminders update within an hour (or when Chrome restarts)." : data.error);
  }

  return (
    <form onSubmit={save} className="card max-w-2xl p-5">
      <h2 className="mb-4 text-lg font-bold">Settings</h2>
      <label className="label">Company name</label>
      <input className="input mb-3" value={s.companyName} onChange={(e) => setS({ ...s, companyName: e.target.value })} />
      <label className="label">Time zone</label>
      <input className="input mb-3" value={s.timezone} onChange={(e) => setS({ ...s, timezone: e.target.value })} placeholder="Asia/Karachi" />
      <h3 className="mb-1 mt-2 text-sm font-bold text-slate-800">Report windows</h3>
      <p className="mb-3 text-xs text-slate-500">Each report can only be written and sent inside its own window. Outside it, the report is locked.</p>
      <div className="mb-4 overflow-hidden rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr><th className="px-3 py-2">Report</th><th className="px-3 py-2">Opens</th><th className="px-3 py-2">Closes</th><th className="px-3 py-2">🔔 Alarm at</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="px-3 py-2 font-medium">🌅 Morning</td>
              <td className="px-3 py-2"><input type="time" className="input py-1.5" value={s.startTime} onChange={(e) => setS({ ...s, startTime: e.target.value })} /></td>
              <td className="px-3 py-2"><input type="time" className="input py-1.5" value={s.midOpen} onChange={(e) => setS({ ...s, midOpen: e.target.value })} /></td>
              <td className="px-3 py-2 text-xs text-slate-500">at opening</td>
            </tr>
            <tr>
              <td className="px-3 py-2 font-medium">☀️ Mid-day</td>
              <td className="px-3 py-2 text-xs text-slate-500">when morning closes</td>
              <td className="px-3 py-2"><input type="time" className="input py-1.5" value={s.endOpen} onChange={(e) => setS({ ...s, endOpen: e.target.value })} /></td>
              <td className="px-3 py-2"><input type="time" className="input py-1.5" value={s.midTime} onChange={(e) => setS({ ...s, midTime: e.target.value })} /></td>
            </tr>
            <tr>
              <td className="px-3 py-2 font-medium">🌙 End of day</td>
              <td className="px-3 py-2 text-xs text-slate-500">when mid-day closes</td>
              <td className="px-3 py-2"><input type="time" className="input py-1.5" value={s.dayClose} onChange={(e) => setS({ ...s, dayClose: e.target.value })} /></td>
              <td className="px-3 py-2"><input type="time" className="input py-1.5" value={s.endTime} onChange={(e) => setS({ ...s, endTime: e.target.value })} /></td>
            </tr>
          </tbody>
        </table>
      </div>
      <label className="mb-4 flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm">
        <input type="checkbox" className="mt-1" checked={s.autoSend} onChange={(e) => setS({ ...s, autoSend: e.target.checked })} />
        <span>
          <b>Send automatically</b>
          <br />
          <span className="text-slate-600">When off, the report is typed into the WhatsApp group and the employee presses Enter themselves (safest for their numbers).</span>
        </span>
      </label>
      <button className="btn-primary">Save settings</button>
      {msg && <p className="mt-3 text-sm text-slate-700">{msg}</p>}
    </form>
  );
}

function AdminHistory() {
  const [users, setUsers] = useState<User[]>([]);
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
        <select className="input w-auto min-w-56" value={userId} onChange={(e) => setUserId(e.target.value)}>
          {users.map((u) => (
            <option key={u.id} value={u.id}>{u.name}{u.role === "ADMIN" ? " (admin)" : ""}{u.active ? "" : " – inactive"}</option>
          ))}
        </select>
      </div>
      {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      {userId && <HistoryView userId={userId} />}
    </section>
  );
}
