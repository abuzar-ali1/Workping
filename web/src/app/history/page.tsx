"use client";
import { apiFetch } from "@/lib/http";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import HistoryView from "@/components/HistoryView";

type User = { id: string; name: string; role: string };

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

  if (!user) return <div className="p-8 text-slate-500">Loading…</div>;

  return (
    <>
      <Header name={user.name} isAdmin={user.role === "ADMIN"} active="history" />
      <div className="bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-600 pb-16 pt-8 text-white">
        <div className="mx-auto max-w-5xl px-4">
          <h1 className="text-2xl font-bold sm:text-3xl">My report history</h1>
          <p className="mt-1 text-emerald-100">Every day with your morning, mid-day and end-of-day reports.</p>
        </div>
      </div>
      <main className="mx-auto -mt-10 max-w-5xl px-4 pb-10">
        <HistoryView />
      </main>
    </>
  );
}
