"use client";
import { apiFetch } from "@/lib/http";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import HistoryView from "@/components/HistoryView";
import { HeroBg, PageSkeleton } from "@/components/ui";

type User = { id: string; name: string; role: string; checklist?: boolean };

export default function HistoryPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    (async () => {
      const r = await apiFetch("/api/me");
      if (r.status === 401) return router.replace("/login");
      if (r.ok) setUser((await r.json()).user);
    })();
  }, [router]);

  if (!user) return <PageSkeleton aside={false} />;

  return (
    <>
      <Header name={user.name} isAdmin={user.role === "ADMIN"} checklist={user.checklist} active="history" />
      <div className="hero pb-20 pt-8">
        <HeroBg />
        <div className="relative mx-auto max-w-5xl px-4">
          <h1 className="animate-fade-up text-2xl font-extrabold tracking-tight sm:text-4xl">My report history</h1>
          <p className="mt-1.5 animate-fade-up text-emerald-100 [animation-delay:80ms]">Every day with your morning, mid-day and end-of-day reports.</p>
        </div>
      </div>
      <main className="relative mx-auto -mt-14 max-w-5xl px-4 pb-10">
        <HistoryView />
      </main>
    </>
  );
}
