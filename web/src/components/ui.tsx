"use client";
// Small shared building blocks for loading states and motion.
import { useEffect, useRef, useState } from "react";

export function Spinner({ className = "h-4 w-4", light = true }: { className?: string; light?: boolean }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={`inline-block shrink-0 animate-spin rounded-full border-2 ${light ? "border-white/35 border-t-white" : "border-emerald-200 border-t-emerald-600"} ${className}`}
    />
  );
}

/** Three bouncing dots, e.g. "AI is polishing…". */
export function Dots() {
  return (
    <span className="inline-flex gap-1" aria-hidden>
      {[0, 1, 2].map((i) => (
        <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-current" style={{ animationDelay: `${i * 150}ms` }} />
      ))}
    </span>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} />;
}

/** Counts up (or down) smoothly to the new value. */
export function AnimatedNumber({ value, duration = 800 }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(a + (value - a) * eased));
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <>{shown}</>;
}

/** Floating light blobs and a faint grid behind the gradient page headers. */
export function HeroBg() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <div className="absolute -right-20 -top-24 h-72 w-72 animate-float rounded-full bg-emerald-300/25 blur-3xl" />
      <div className="absolute -bottom-24 left-10 h-64 w-64 animate-float-slow rounded-full bg-teal-200/20 blur-3xl" />
      <div className="absolute right-1/3 top-6 h-40 w-40 animate-float rounded-full bg-lime-200/10 blur-2xl [animation-delay:-4s]" />
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: "linear-gradient(white 1px, transparent 1px), linear-gradient(90deg, white 1px, transparent 1px)",
          backgroundSize: "36px 36px",
          maskImage: "radial-gradient(ellipse at 70% 0%, black 30%, transparent 75%)",
        }}
      />
    </div>
  );
}

export function Logo({ size = "h-8 w-8", text = "text-base" }: { size?: string; text?: string }) {
  return (
    <span className={`relative grid ${size} place-items-center rounded-xl bg-gradient-to-br from-emerald-300 via-emerald-500 to-teal-600 font-extrabold ${text} text-white shadow-lg shadow-emerald-900/30 ring-1 ring-white/30`}>
      W
      <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-lime-300 ring-2 ring-emerald-900/40">
        <span className="absolute inset-0 animate-ping rounded-full bg-lime-300" />
      </span>
    </span>
  );
}

/** Full-screen branded loader for route changes. */
export function BrandLoader({ label = "Loading WorkPing" }: { label?: string }) {
  return (
    <div className="grid min-h-screen place-items-center">
      <div className="flex animate-fade-in flex-col items-center gap-4">
        <div className="relative">
          <span className="absolute inset-0 animate-ping rounded-2xl bg-emerald-400/30" />
          <Logo size="h-14 w-14" text="text-2xl" />
        </div>
        <p className="flex items-center gap-2 text-sm font-medium text-slate-500">
          {label} <Dots />
        </p>
      </div>
    </div>
  );
}

/** Placeholder of a logged-in page (header + gradient hero + cards) while it loads. */
export function PageSkeleton({ cards = 3, aside = true }: { cards?: number; aside?: boolean }) {
  return (
    <div className="animate-fade-in" aria-busy="true">
      <div className="h-[57px] bg-emerald-950" />
      <div className="hero pb-20 pt-8">
        <HeroBg />
        <div className="relative mx-auto max-w-5xl space-y-3 px-4">
          <div className="h-4 w-40 animate-pulse rounded bg-white/20" />
          <div className="h-8 w-72 animate-pulse rounded-lg bg-white/25" />
          <div className="h-4 w-52 animate-pulse rounded bg-white/15" />
        </div>
      </div>
      <main className="relative mx-auto -mt-14 max-w-5xl space-y-5 px-4 pb-10">
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: cards }).map((_, i) => (
            <div key={i} className="card space-y-3 p-4">
              <div className="flex justify-between"><Skeleton className="h-8 w-8 rounded-full" /><Skeleton className="h-5 w-16 rounded-full" /></div>
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-40" />
            </div>
          ))}
        </div>
        <div className={`grid gap-5 ${aside ? "lg:grid-cols-[1fr_300px]" : ""}`}>
          <div className="card space-y-4 p-5">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-4 w-72" />
            <Skeleton className="h-40 w-full rounded-xl" />
            <div className="flex justify-end"><Skeleton className="h-10 w-40 rounded-xl" /></div>
          </div>
          {aside && (
            <div className="card space-y-3 p-5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-2 w-full rounded-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

/** Animated check mark in a circle, for success moments. */
export function SuccessCheck({ className = "h-14 w-14" }: { className?: string }) {
  return (
    <span className={`relative grid ${className} animate-pop place-items-center rounded-full bg-gradient-to-br from-emerald-400 to-teal-600 text-white shadow-lg shadow-emerald-600/30`}>
      <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/40 [animation-iteration-count:2]" />
      <svg viewBox="0 0 24 24" className="relative h-1/2 w-1/2" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12.5l4.5 4.5L19 7.5" strokeDasharray={48} className="animate-draw" />
      </svg>
    </span>
  );
}
