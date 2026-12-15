"use client";
import { apiFetch } from "@/lib/http";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import { AddChecklistItem, ChecklistForm, ChecklistHistory, type ChecklistDay } from "@/components/Checklist";
import { HeroBg, PageSkeleton } from "@/components/ui";

type User = { id: string; name: string; role: string; checklist?: boolean };
type Data =
  | { role: "none" }
  | { role: "doer"; today: string; items: string[]; history: ChecklistDay[] }
  | { role: "admin"; today: string; items: string[]; doers: { id: string; name: string }[]; doer: { id: string; name: string } | null; history: ChecklistDay[] };

export default function ChecklistPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [justSent, setJustSent] = useState(false);
  const [pick, setPick] = useState(""); // admins: whose checklist to show

  const load = useCallback(async () => {
    const r = await apiFetch(`/api/checklist${pick ? `?userId=${encodeURIComponent(pick)}` : ""}`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setError(d.error || "Could not load the checklist.");
    setData(d);
  }, [pick]);

  useEffect(() => {
    (async () => {
      const r = await apiFetch("/api/me");
      if (r.status === 401) return router.replace("/login");
      if (r.ok) setUser((await r.json()).user);
      await load();
    })();
  }, [router, load]);

  if (!user || (!data && !error)) return <PageSkeleton aside={false} />;
  const today = data && data.role !== "none" ? data.history.find((h) => h.day === data.today) : undefined;

  async function addItem(item: string) {
    const r = await apiFetch("/api/checklist/items", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ item }) });
    if (!r.ok) return (await r.json().catch(() => ({}))).error || "Could not add it.";
    setJustSent(false);
    await load();
    return "";
  }

  return (
    <>
      <Header name={user.name} isAdmin={user.role === "ADMIN"} checklist={user.checklist} active="checklist" />
      <div className="hero pb-20 pt-8">
        <HeroBg />
        <div className="relative mx-auto max-w-3xl px-4">
          <h1 className="animate-fade-up text-2xl font-extrabold tracking-tight sm:text-4xl">Daily office checklist</h1>
          <p className="mt-1.5 animate-fade-up text-emerald-100 [animation-delay:80ms]">
            {data?.role === "admin"
              ? data.doer ? "See what was done in the office each day and what was missing." : "Give someone checklist access to start."
              : "Tick what's done in the office and save it, once a day."}
          </p>
        </div>
      </div>
      <main className="relative mx-auto -mt-14 max-w-3xl space-y-5 px-4 pb-10">
        {error && <p className="card p-5 text-sm text-red-700">{error}</p>}

        {data?.role === "none" && (
          <p className="card p-6 text-center text-slate-600">The daily checklist is done by another employee.</p>
        )}

        {data?.role === "doer" && (
          <>
            {justSent && (
              <p className="card animate-pop border-emerald-200 bg-emerald-50 p-4 font-semibold text-emerald-900">
                ✅ Saved.{" "}
                {today && today.results.every((r) => r.ok)
                  ? "Everything is done."
                  : `Not done: ${today?.results.filter((r) => !r.ok).map((r) => r.item).join(", ")}.`}
              </p>
            )}
            <ChecklistForm key={`${today?.at ?? "new"}-${data.items.length}`} items={data.items} saved={today} onDone={() => { setJustSent(true); void load(); }} />
            <section className="card p-5">
              <AddChecklistItem label="Something missing from the list? Add it" onAdd={addItem} />
              <p className="mt-2 text-xs text-slate-400">It appears in the list above for every day from now on.</p>
            </section>
            <ChecklistHistory history={data.history} today={data.today} />
          </>
        )}

        {data?.role === "admin" && (
          !data.doer ? (
            <div className="card p-6 text-center">
              <p className="text-slate-600">Nobody has checklist access yet.</p>
              <p className="mt-1 text-sm text-slate-500">In Admin → Employees, press <b>📋 Checklist: Off</b> on the person to turn it on (or tick it when you add a new employee).</p>
              <Link href="/admin?tab=people" className="btn-primary mt-4 inline-flex">Open Employees</Link>
            </div>
          ) : (
            <>
              {data.doers.length > 1 && (
                <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
                  <span className="font-semibold">Show the checklist of</span>
                  <select className="input w-auto min-w-48" value={data.doer.id} onChange={(e) => setPick(e.target.value)}>
                    {data.doers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </section>
              )}
              <section className="card p-5">
                <h2 className="text-lg font-bold">📋 Today · {data.doer.name}</h2>
                {!today ? (
                  <p className="mt-1 text-slate-600">{data.doer.name} hasn&apos;t saved today&apos;s checklist yet.</p>
                ) : (
                  <>
                    <p className="mt-1 text-sm text-slate-500">
                      Saved by {data.doer.name} at {new Date(today.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                    </p>
                    <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
                      {today.results.map((r) => (
                        <li key={r.item} className={`rounded-lg px-3 py-2 text-sm font-medium ${r.ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-700"}`}>
                          {r.ok ? "✓" : "✗"} {r.item}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
              <section className="card p-5">
                <AddChecklistItem label="Add something to the office checklist" onAdd={addItem} />
                <p className="mt-2 text-xs text-slate-400">
                  Everyone with checklist access sees it from now on. To remove items: <Link href="/admin?tab=checklist" className="font-semibold text-emerald-700 hover:underline">Admin → Checklist</Link>. To give or take away access: <Link href="/admin?tab=people" className="font-semibold text-emerald-700 hover:underline">Admin → Employees</Link>.
                </p>
              </section>
              <ChecklistHistory history={data.history} today={data.today} />
            </>
          )
        )}
      </main>
    </>
  );
}
