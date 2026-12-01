"use client";
import { apiFetch } from "@/lib/http";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function Header({ name, isAdmin, active }: { name: string; isAdmin: boolean; active: "report" | "history" | "admin" }) {
  const router = useRouter();
  const [showPw, setShowPw] = useState(false);
  const [menu, setMenu] = useState(false);

  async function logout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }
  const tab = (on: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium transition ${on ? "bg-white/15 text-white" : "text-emerald-100 hover:bg-white/10 hover:text-white"}`;
  const initials = name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <>
    <header className="sticky top-0 z-10 border-b border-white/10 bg-emerald-900/95 text-white backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex items-center gap-5">
          <span className="flex items-center gap-2 text-lg font-bold">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-emerald-400 to-teal-500 text-white shadow">W</span>
            WorkPing
          </span>
          <nav className="flex gap-1">
            <Link href="/" className={tab(active === "report")}>My Report</Link>
            <Link href="/history" className={tab(active === "history")}>History</Link>
            {isAdmin && <Link href="/admin" className={tab(active === "admin")}>Admin</Link>}
          </nav>
        </div>
        <div className="relative">
          <button onClick={() => setMenu((m) => !m)} className="flex items-center gap-2 rounded-full py-1 pl-1 pr-3 hover:bg-white/10">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-white/15 text-xs font-bold">{initials}</span>
            <span className="hidden text-sm sm:inline">{name}</span>
            <span className="text-xs text-emerald-200">▾</span>
          </button>
          {menu && (
            <div className="absolute right-0 mt-2 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-sm text-slate-700 shadow-lg" onMouseLeave={() => setMenu(false)}>
              <button onClick={() => { setMenu(false); setShowPw(true); }} className="block w-full px-4 py-2 text-left hover:bg-slate-50">🔑 Change password</button>
              <button onClick={logout} className="block w-full px-4 py-2 text-left text-red-600 hover:bg-red-50">↪ Log out</button>
            </div>
          )}
        </div>
      </div>
    </header>
    {showPw && <ChangePassword onClose={() => setShowPw(false)} />}
    </>
  );
}

function ChangePassword({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (next !== confirm) return setMsg("The new passwords don't match.");
    setBusy(true);
    const r = await apiFetch("/api/me/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: current, newPassword: next }),
    });
    const data = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg(data.error || "Could not change the password.");
    setDone(true);
    setMsg("Password changed ✓");
  }

  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-black/30 px-4" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="card w-full max-w-sm p-5">
        <h2 className="mb-4 text-lg font-bold">Change password</h2>
        <label className="label">Current password</label>
        <input type="password" className="input mb-3" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
        <label className="label">New password (8+ characters)</label>
        <input type="password" className="input mb-3" value={next} onChange={(e) => setNext(e.target.value)} minLength={8} autoComplete="new-password" required />
        <label className="label">Repeat new password</label>
        <input type="password" className="input mb-4" value={confirm} onChange={(e) => setConfirm(e.target.value)} minLength={8} autoComplete="new-password" required />
        {msg && <p className={`mb-3 text-sm ${done ? "text-emerald-700" : "text-red-700"}`}>{msg}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>{done ? "Close" : "Cancel"}</button>
          {!done && <button className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>}
        </div>
      </form>
    </div>
  );
}
