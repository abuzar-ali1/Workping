"use client";
import { apiFetch } from "@/lib/http";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Logo, Spinner, SuccessCheck } from "@/components/ui";

type Active = "report" | "history" | "checklist" | "admin";

export default function Header({ name, isAdmin, active, checklist = false }: { name: string; isAdmin: boolean; active: Active; checklist?: boolean }) {
  const router = useRouter();
  const [showPw, setShowPw] = useState(false);
  const [menu, setMenu] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [going, setGoing] = useState<Active | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [menu]);

  async function logout() {
    setLeaving(true);
    await apiFetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  const links: { id: Active; href: string; label: string }[] = [
    { id: "report", href: "/", label: "My Report" },
    { id: "history", href: "/history", label: "History" },
    ...(checklist ? [{ id: "checklist" as const, href: "/checklist", label: "Checklist" }] : []),
    ...(isAdmin ? [{ id: "admin" as const, href: "/admin", label: "Admin" }] : []),
  ];
  const initials = name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-white/10 bg-emerald-950/90 text-white shadow-lg shadow-emerald-950/10 backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-3 sm:gap-6">
            <Link href="/" className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight">
              <Logo />
              <span className="hidden sm:inline">WorkPing</span>
            </Link>
            <nav className="flex gap-0.5 rounded-xl bg-white/5 p-1 ring-1 ring-white/10">
              {links.map((l) => {
                const on = active === l.id;
                return (
                  <Link
                    key={l.id}
                    href={l.href}
                    onClick={() => !on && setGoing(l.id)}
                    className={`relative flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold transition-all duration-300 sm:px-3 ${on ? "bg-white text-emerald-900 shadow-sm" : "text-emerald-100/80 hover:bg-white/10 hover:text-white"}`}
                  >
                    {going === l.id && <Spinner className="h-3 w-3" />}
                    {l.label}
                  </Link>
                );
              })}
            </nav>
          </div>
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setMenu((m) => !m)}
              className={`flex items-center gap-2 rounded-full py-1 pl-1 pr-2 transition hover:bg-white/10 sm:pr-3 ${menu ? "bg-white/10" : ""}`}
              aria-expanded={menu}
            >
              <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-emerald-300 to-teal-500 text-xs font-bold text-emerald-950 ring-2 ring-white/20">{initials}</span>
              <span className="hidden max-w-36 truncate text-sm font-medium sm:inline">{name}</span>
              <svg className={`h-3.5 w-3.5 text-emerald-200 transition-transform duration-300 ${menu ? "rotate-180" : ""}`} viewBox="0 0 20 20" fill="currentColor"><path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4z" /></svg>
            </button>
            {menu && (
              <div className="absolute right-0 mt-2 w-56 origin-top-right animate-scale-in overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 text-sm text-slate-700 shadow-2xl shadow-slate-900/20">
                <div className="border-b border-slate-100 px-3 pb-2.5 pt-1.5">
                  <p className="truncate font-semibold text-slate-900">{name}</p>
                  <p className="text-xs text-slate-500">{isAdmin ? "Administrator" : "Employee"}</p>
                </div>
                <button onClick={() => { setMenu(false); setShowPw(true); }} className="mt-1 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left transition hover:bg-slate-50">
                  <span>🔑</span> Change password
                </button>
                <button onClick={logout} disabled={leaving} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-red-600 transition hover:bg-red-50">
                  {leaving ? <Spinner className="h-3.5 w-3.5" light={false} /> : <span>↪</span>} {leaving ? "Logging out…" : "Log out"}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      {showPw && <ChangePassword onClose={() => setShowPw(false)} />}
    </>
  );
}

export function Modal({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 grid animate-fade-in place-items-center bg-slate-950/50 px-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-sm animate-pop" onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>
  );
}

function ChangePassword({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (next !== confirm) { setShake((n) => n + 1); return setMsg("The new passwords don't match."); }
    setBusy(true);
    setMsg("");
    const r = await apiFetch("/api/me/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: current, newPassword: next }),
    });
    const data = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setShake((n) => n + 1); return setMsg(data.error || "Could not change the password."); }
    setDone(true);
  }

  return (
    <Modal onClose={onClose}>
      {done ? (
        <div className="card flex flex-col items-center p-8 text-center">
          <SuccessCheck />
          <h2 className="mt-4 text-lg font-bold">Password changed</h2>
          <p className="mt-1 text-sm text-slate-500">Use your new password the next time you log in.</p>
          <button className="btn-primary mt-5 w-full" onClick={onClose}>Done</button>
        </div>
      ) : (
        <form onSubmit={submit} className="card p-6">
          <h2 className="text-lg font-bold">Change password</h2>
          <p className="mb-5 text-sm text-slate-500">At least 8 characters.</p>
          <label className="label">Current password</label>
          <input type="password" className="input mb-3" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required autoFocus />
          <label className="label">New password</label>
          <input type="password" className="input mb-3" value={next} onChange={(e) => setNext(e.target.value)} minLength={8} autoComplete="new-password" required />
          <label className="label">Repeat new password</label>
          <input type="password" className="input mb-4" value={confirm} onChange={(e) => setConfirm(e.target.value)} minLength={8} autoComplete="new-password" required />
          {msg && <p key={shake} className="mb-3 animate-shake rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{msg}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button className="btn-primary min-w-24" disabled={busy}>{busy ? <><Spinner /> Saving…</> : "Save"}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
