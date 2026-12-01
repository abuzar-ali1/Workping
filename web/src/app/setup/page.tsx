"use client";
// Public setup guide for employees: send them <your WorkPing address>/setup.
// The checklist turns green by itself as each step is done (it talks to the extension when it is installed).
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { checkWhatsApp } from "@/lib/extension";
import { to12h, type ScheduleTimes } from "@/lib/time";
import { HeroBg, Logo, Spinner } from "@/components/ui";

type Ext = "checking" | "missing" | "not-linked" | "ready";
type Wa = "checking" | "LOGGED_IN" | "NOT_LOGGED_IN" | "NOT_OPEN" | "LOADING" | "unknown";

// Ask the extension who it is. It answers with its version once this address is saved in its settings,
// and with an error ("not your WorkPing app") while it is installed but not linked to this address yet.
function askExtension(): Promise<{ version?: string; error?: string } | null> {
  return new Promise((resolve) => {
    const requestId = Math.random().toString(36).slice(2);
    const timer = setTimeout(() => { window.removeEventListener("message", on); resolve(null); }, 1500);
    function on(e: MessageEvent) {
      if (e.source !== window || e.data?.source !== "workping-ext" || e.data?.requestId !== requestId) return;
      clearTimeout(timer);
      window.removeEventListener("message", on);
      resolve(e.data.payload);
    }
    window.addEventListener("message", on);
    window.postMessage({ source: "workping-app", type: "PING", requestId }, window.location.origin);
  });
}

export default function SetupPage() {
  const [origin, setOrigin] = useState("");
  const [ext, setExt] = useState<Ext>("checking");
  const [version, setVersion] = useState("");
  const [wa, setWa] = useState<Wa>("checking");
  const [copied, setCopied] = useState("");
  const [sched, setSched] = useState<ScheduleTimes | null>(null);
  const [company, setCompany] = useState("");

  const check = useCallback(async () => {
    const r = await askExtension();
    if (!r) return setExt("missing");
    if (!r.version) return setExt("not-linked");
    setVersion(r.version);
    setExt("ready");
    const s = await checkWhatsApp();
    setWa((s?.state as Wa) ?? "unknown");
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    fetch("/api/schedule").then((r) => r.json()).then((s) => { setSched(s); setCompany(s.companyName); }).catch(() => {});
    check();
    const t = setInterval(check, 4000);
    return () => clearInterval(t);
  }, [check]);

  async function copy(text: string, what: string) {
    await navigator.clipboard.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(""), 2000);
  }

  const installed = ext === "not-linked" || ext === "ready";
  const waOk = wa === "LOGGED_IN";

  return (
    <div className="min-h-screen">
      <div className="hero pb-20 pt-10">
        <HeroBg />
        <div className="relative mx-auto max-w-3xl px-4">
          <span className="flex animate-fade-up items-center gap-2.5 text-lg font-extrabold tracking-tight">
            <Logo size="h-9 w-9" />
            WorkPing{company && <span className="font-normal text-emerald-100"> · {company}</span>}
          </span>
          <h1 className="mt-6 animate-fade-up text-3xl font-extrabold tracking-tight [animation-delay:80ms] sm:text-4xl">Set up WorkPing on your computer</h1>
          <p className="mt-2 max-w-xl animate-fade-up text-emerald-100 [animation-delay:160ms]">
            Takes about 5 minutes, once. Use <b>Google Chrome</b> on your work computer. The checks below turn green by themselves as you go.
          </p>
        </div>
      </div>

      <main className="relative mx-auto -mt-12 max-w-3xl space-y-4 px-4 pb-16">
        <Progress done={[installed, ext === "ready", waOk].filter(Boolean).length} />
        <Step n={1} done={installed} title="Download and install the WorkPing extension">
          <a href="/WorkPing-extension.zip" download className="btn-primary group"><span className="transition-transform group-hover:translate-y-0.5">⬇</span> Download WorkPing extension</a>
          <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-sm text-slate-600">
            <li>Open the downloaded zip and <b>extract</b> it (right-click → <i>Extract All…</i>). Put the <b>WorkPing-extension</b> folder somewhere it can stay, e.g. Documents. Don&apos;t delete it later.</li>
            <li>
              In Chrome, open <Code>chrome://extensions</Code>
              <button className="ml-2 text-xs font-semibold text-emerald-700 hover:underline" onClick={() => copy("chrome://extensions", "ext")}>
                {copied === "ext" ? "Copied ✓" : "Copy"}
              </button>{" "}
              (paste it in the address bar).
            </li>
            <li>Turn on <b>Developer mode</b> (top right).</li>
            <li>Click <b>Load unpacked</b> and choose the <b>WorkPing-extension</b> folder.</li>
            <li>Click the puzzle icon 🧩 in Chrome&apos;s toolbar and <b>pin</b> WorkPing.</li>
          </ol>
          <Status ok={installed} wait={ext === "checking"} okText={`Extension installed${version ? ` (v${version})` : ""}`} badText="Extension not found yet – after installing it, reload this page" />
        </Step>

        <Step n={2} done={ext === "ready"} title="Connect the extension to this WorkPing">
          <p className="text-sm text-slate-600">A WorkPing settings page opened when you installed it. Paste this address there and click <b>Save settings</b>:</p>
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 pl-4">
            <code className="flex-1 truncate text-sm font-semibold text-slate-800">{origin}</code>
            <button className="btn-secondary py-1.5" onClick={() => copy(origin, "url")}>{copied === "url" ? "Copied ✓" : "Copy"}</button>
          </div>
          <p className="mt-2 text-xs text-slate-500">Settings page closed? Right-click the WorkPing icon → <i>Options</i>. Then reload this page.</p>
          <Status ok={ext === "ready"} wait={ext === "checking"} okText="Connected to this WorkPing" badText={installed ? "Not connected yet – save the address above, then reload this page" : "Do step 1 first"} />
        </Step>

        <Step n={3} done={waOk} title="Log in to WhatsApp Web">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-600">
            <li>Open <a className="font-semibold text-emerald-700 hover:underline" href="https://web.whatsapp.com" target="_blank" rel="noreferrer">web.whatsapp.com</a> in Chrome.</li>
            <li>On your phone: WhatsApp → <b>Settings</b> → <b>Linked devices</b> → <b>Link a device</b>, and scan the QR code.</li>
            <li>Keep that tab open. Make sure you are a member of your team&apos;s report group.</li>
          </ol>
          <Status
            ok={waOk}
            wait={ext === "ready" && wa === "checking"}
            okText="WhatsApp Web is logged in"
            badText={ext !== "ready" ? "Do steps 1–2 first" : wa === "NOT_LOGGED_IN" ? "WhatsApp Web is open but not logged in – scan the QR code" : "WhatsApp Web is not open yet"}
          />
        </Step>

        <Step n={4} done={false} title="Turn on alerts and test the alarm">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-600">
            <li>Windows <b>Settings → System → Notifications</b>: notifications on, <b>Google Chrome</b> on, and <b>Do not disturb / Focus</b> off during work hours.</li>
            <li>Open the WorkPing extension settings and click <b>🚨 Test final warning</b>. You should hear a siren, see a notification and a WorkPing window should pop up.</li>
            <li>Keep <b>Chrome open</b> all work day (minimised is fine). If Chrome is closed, no alarms can reach you.</li>
          </ul>
        </Step>

        <Step n={5} done={false} title="Log in and send your report">
          <p className="text-sm text-slate-600">Use the email and password your admin gave you. You can change your password after logging in (click your name → Change password).</p>
          <Link href="/login" className="btn-primary mt-3">Go to login →</Link>
        </Step>

        {sched && (
          <section className="card animate-fade-up p-5 [animation-delay:500ms]">
            <h2 className="mb-3 font-bold">When to send your reports</h2>
            <div className="grid gap-2 sm:grid-cols-3">
              {[
                ["🌅", "Morning", sched.startTime, sched.midOpen, sched.startTime],
                ["☀️", "Mid-day", sched.midOpen, sched.endOpen, sched.midTime],
                ["🌙", "End of day", sched.endOpen, sched.dayClose, sched.endTime],
              ].map(([e, name, from, to, alarm]) => (
                <div key={name} className="rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-100 transition duration-300 hover:-translate-y-0.5 hover:bg-white hover:shadow-md">
                  <p className="font-semibold">{e} {name}</p>
                  <p className="text-slate-600">{to12h(from)} – {to12h(to)}</p>
                  <p className="text-xs text-slate-400">🔔 alarm at {to12h(alarm)}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Each report can only be sent inside its time. If you ignore the alarm you get up to 3 warnings, 10 minutes apart, until you send it.
            </p>
          </section>
        )}
      </main>
    </div>
  );
}

function Progress({ done }: { done: number }) {
  const pct = Math.round((done / 3) * 100);
  return (
    <div className="card animate-fade-up p-4">
      <div className="mb-2 flex items-center justify-between text-sm">
        <span className="font-semibold text-slate-700">{done === 3 ? "🎉 All checks passed. You're ready!" : "Setup progress"}</span>
        <span className="font-bold tabular-nums text-emerald-700">{done}/3 checks</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-500 transition-[width] duration-700 ease-out" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: React.ReactNode }) {
  return (
    <section style={{ animationDelay: `${n * 80}ms` }} className={`card animate-fade-up p-5 ${done ? "border-emerald-300 bg-gradient-to-br from-emerald-50/50 to-white" : ""}`}>
      <h2 className="mb-3 flex items-center gap-3 font-bold">
        <span
          key={String(done)}
          className={`grid h-8 w-8 shrink-0 animate-pop place-items-center rounded-full text-sm ${done ? "bg-gradient-to-br from-emerald-400 to-teal-600 text-white shadow-md shadow-emerald-600/30" : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"}`}
        >
          {done ? "✓" : n}
        </span>
        {title}
      </h2>
      <div className="pl-11">{children}</div>
    </section>
  );
}

function Status({ ok, wait, okText, badText }: { ok: boolean; wait: boolean; okText: string; badText: string }) {
  if (wait)
    return (
      <p className="mt-4 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-500">
        <Spinner className="h-3.5 w-3.5" light={false} /> Checking…
      </p>
    );
  return (
    <p
      key={String(ok)}
      className={`mt-4 flex animate-fade-up items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium ${ok ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200" : "bg-amber-50 text-amber-800 ring-1 ring-amber-200"}`}
    >
      {ok ? <span>✅</span> : <span className="ml-1 mr-0.5 h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-500" />} {ok ? okText : badText}
    </p>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return <code className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[13px] font-semibold text-slate-800">{children}</code>;
}
