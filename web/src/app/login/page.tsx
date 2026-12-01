"use client";
import { apiFetch } from "@/lib/http";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { HeroBg, Logo, Spinner, SuccessCheck } from "@/components/ui";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);
  const [times, setTimes] = useState<string[] | null>(null);

  useEffect(() => {
    fetch("/api/schedule")
      .then((r) => r.json())
      .then((s) => setTimes([[s.startTime, s.midOpen], [s.midOpen, s.endOpen], [s.endOpen, s.dayClose]].map(([a, b]) => `${to12h(a)} – ${to12h(b)}`)))
      .catch(() => setTimes(["9:30 AM – 1:00 PM", "1:00 PM – 4:00 PM", "4:00 PM – 11:00 PM"]));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await apiFetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) {
      setBusy(false);
      setTries((n) => n + 1);
      return setError(data.error || "Login failed. Check your internet connection and try again.");
    }
    setSuccess(true);
    router.replace(data.user.role === "ADMIN" ? "/admin" : "/");
  }

  const slots: [string, string][] = [["🌅", "Morning report"], ["☀️", "Mid-day report"], ["🌙", "End-of-day report"]];

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hero hidden p-12 lg:flex lg:flex-col lg:justify-between">
        <HeroBg />
        <span className="relative flex animate-fade-up items-center gap-3 text-xl font-extrabold tracking-tight">
          <Logo size="h-10 w-10" text="text-lg" /> WorkPing
        </span>
        <div className="relative">
          <h2 className="animate-fade-up text-5xl font-extrabold leading-[1.1] tracking-tight [animation-delay:100ms]">
            Daily reports,<br />
            <span className="bg-gradient-to-r from-lime-200 via-emerald-200 to-teal-100 bg-clip-text text-transparent">without the hassle.</span>
          </h2>
          <p className="mt-5 max-w-md animate-fade-up text-emerald-100 [animation-delay:200ms]">
            Write in your own words. AI polishes it. It goes to your team&apos;s WhatsApp group from your own number.
          </p>
          <ul className="mt-9 space-y-3 text-sm">
            {slots.map(([e, l], i) => (
              <li
                key={l}
                style={{ animationDelay: `${300 + i * 90}ms` }}
                className="flex w-[26rem] max-w-full animate-fade-up items-center justify-between rounded-2xl bg-white/10 px-4 py-3.5 ring-1 ring-white/15 backdrop-blur transition duration-300 hover:translate-x-1 hover:bg-white/15"
              >
                <span className="flex items-center gap-3"><span className="text-xl">{e}</span>{l}</span>
                {times ? <span className="animate-fade-in font-semibold">{times[i]}</span> : <span className="h-4 w-32 animate-pulse rounded bg-white/20" />}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative flex animate-fade-up items-center gap-2 text-xs text-emerald-100/90 [animation-delay:600ms]">
          <span className="inline-block animate-wiggle">🔔</span> You get an alarm and up to 3 warnings until each report is sent.
        </p>
      </section>

      <div className="grid place-items-center px-4 py-10">
        {success ? (
          <div className="flex animate-fade-in flex-col items-center gap-4 text-center">
            <SuccessCheck className="h-16 w-16" />
            <p className="text-lg font-bold">Welcome back!</p>
            <p className="flex items-center gap-2 text-sm text-slate-500"><Spinner className="h-4 w-4" light={false} /> Opening your dashboard…</p>
          </div>
        ) : (
          <form onSubmit={submit} className="w-full max-w-sm animate-fade-up">
            <div className="mb-8 flex items-center gap-3">
              <span className="lg:hidden"><Logo size="h-11 w-11" text="text-lg" /></span>
              <div>
                <h1 className="text-3xl font-extrabold tracking-tight">Welcome back</h1>
                <p className="text-sm text-slate-500">Log in to send your task report</p>
              </div>
            </div>
            <label className="label" htmlFor="email">Email</label>
            <input id="email" type="email" className="input mb-4 py-3" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus disabled={busy} />
            <label className="label" htmlFor="password">Password</label>
            <div className="relative mb-4">
              <input id="password" type={showPw ? "text" : "password"} className="input py-3 pr-16" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required disabled={busy} />
              <button type="button" onClick={() => setShowPw((s) => !s)} className="absolute inset-y-0 right-2 my-auto h-8 rounded-lg px-2 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800">
                {showPw ? "Hide" : "Show"}
              </button>
            </div>
            {error && <p key={tries} className="mb-4 animate-shake rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <button className="btn-primary group w-full py-3.5 text-base" disabled={busy}>
              {busy ? <><Spinner /> Logging in…</> : <>Log in <span className="transition-transform duration-300 group-hover:translate-x-1">→</span></>}
            </button>
            <p className="mt-8 text-center text-sm text-slate-500">
              New here? <a href="/setup" className="font-semibold text-emerald-700 underline-offset-4 hover:underline">Set up WorkPing on this computer</a>
            </p>
          </form>
        )}
      </div>
    </main>
  );
}

function to12h(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
