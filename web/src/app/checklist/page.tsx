"use client";
import { apiFetch } from "@/lib/http";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import { ChecklistForm, ChecklistHistory, type ChecklistDay } from "@/components/Checklist";
import { HeroBg, PageSkeleton } from "@/components/ui";

type User = { id: string; name: string; role: string; checklist?: boolean };
type Data = { assigned: false } | { assigned: true; today: string; items: string[]; history: ChecklistDay[] };

export default function ChecklistPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [justSent, setJustSent] = useState(false);

  const load = useCallback(async () => {
    const r = await apiFetch("/api/checklist");
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setError(d.error || "Could not load the checklist.");
    setData(d);
  }, []);

  useEffect(() => {
    (async () => {
      const r = await apiFetch("/api/me");
      if (r.status === 401) return router.replace("/login");
      if (r.ok) setUser((await r.json()).user);
      await load();
    })();
  }, [router, load]);

  if (!user || (!data && !error)) return <PageSkeleton aside={false} />;
  const todayDone = data?.assigned ? data.history.find((h) => h.day === data.today) : undefined;

  return (
    <>
      <Header name={user.name} isAdmin={user.role === "ADMIN"} checklist={user.checklist} active="checklist" />
      <div className="hero pb-20 pt-8">
        <HeroBg />
        <div className="relative mx-auto max-w-3xl px-4">
          <h1 className="animate-fade-up text-2xl font-extrabold tracking-tight sm:text-4xl">Daily office checklist</h1>
          <p className="mt-1.5 animate-fade-up text-emerald-100 [animation-delay:80ms]">Check the office every morning and submit it once a day.</p>
        </div>
      </div>
      <main className="relative mx-auto -mt-14 max-w-3xl space-y-5 px-4 pb-10">
        {error && <p className="card p-5 text-sm text-red-700">{error}</p>}
        {data && !data.assigned && (
          <p className="card p-6 text-center text-slate-600">The daily checklist isn&apos;t assigned to you. An admin can assign it in Admin → Checklist.</p>
        )}
        {data?.assigned && (
          <>
            {todayDone ? (
              <div className="card animate-pop border-emerald-200 bg-emerald-50 p-5 text-emerald-900">
                <p className="text-lg font-bold">✅ {justSent ? "Submitted. Thank you!" : "Today's checklist is done."}</p>
                <p className="text-sm text-emerald-800/80">
                  {todayDone.results.filter((r) => !r.ok).length === 0
                    ? "Everything was OK."
                    : `Not OK: ${todayDone.results.filter((r) => !r.ok).map((r) => r.item).join(", ")}.`}
                </p>
              </div>
            ) : (
              <ChecklistForm items={data.items} onDone={() => { setJustSent(true); void load(); }} />
            )}
            <ChecklistHistory history={data.history} today={data.today} />
          </>
        )}
      </main>
    </>
  );
}
