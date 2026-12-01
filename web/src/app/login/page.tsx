"use client";
import { apiFetch } from "@/lib/http";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [times, setTimes] = useState(["9:30 AM – 1:00 PM", "1:00 PM – 4:00 PM", "4:00 PM – 11:00 PM"]);

  useEffect(() => {
    fetch("/api/schedule").then((r) => r.json()).then((s) => setTimes([[s.startTime, s.midOpen], [s.midOpen, s.endOpen], [s.endOpen, s.dayClose]].map(([a, b]) => `${to12h(a)} – ${to12h(b)}`))).catch(() => {});
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await apiFetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error || "Login failed.");
    router.replace(data.user.role === "ADMIN" ? "/admin" : "/");
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-emerald-900 via-emerald-700 to-teal-600 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <span className="flex items-center gap-2 text-xl font-bold">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/15 ring-1 ring-white/30">W</span>
          WorkPing
        </span>
        <div>
          <h2 className="text-4xl font-bold leading-tight">Daily reports,<br />without the hassle.</h2>
          <p className="mt-4 max-w-md text-emerald-100">Write in your own words. AI polishes it. It goes to your team&apos;s WhatsApp group from your own number.</p>
          <ul className="mt-8 space-y-3 text-sm">
            {[["🌅", "Morning report", times[0]], ["☀️", "Mid-day report", times[1]], ["🌙", "End-of-day report", times[2]]].map(([e, l, t]) => (
              <li key={l} className="flex w-96 items-center justify-between rounded-xl bg-white/10 px-4 py-3 ring-1 ring-white/15">
                <span>{e} {l}</span><span className="font-semibold">{t}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-emerald-200">🔔 You get an alarm and up to 3 warnings until each report is sent.</p>
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10 blur-2xl" />
      </section>
      <div className="grid place-items-center px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 text-lg font-bold text-white shadow lg:hidden">W</span>
          <div>
            <h1 className="text-2xl font-bold">Welcome back</h1>
            <p className="text-sm text-slate-500">Log in to send your task report</p>
          </div>
        </div>
        <label className="label" htmlFor="email">Email</label>
        <input id="email" type="email" className="input mb-4" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
        <label className="label" htmlFor="password">Password</label>
        <input id="password" type="password" className="input mb-4" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button className="btn-primary w-full py-3" disabled={busy}>{busy ? "Logging in…" : "Log in →"}</button>
        <p className="mt-6 text-center text-sm text-slate-500">New here? <a href="/setup" className="font-semibold text-emerald-700 hover:underline">Set up WorkPing on this computer</a></p>
      </form>
      </div>
    </main>
  );
}

function to12h(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
