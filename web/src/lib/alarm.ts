"use client";
// In-page alarm + reminders. Used only when the WorkPing Chrome extension is NOT installed
// (the extension does this better: it works even when this tab is closed).

import { useEffect, useRef } from "react";
import { nowInZone, REMIND_KEY, SLOT_ORDER, slotWindows, toMinutes, type ScheduleTimes, type Slot } from "./time";

let ctx: AudioContext | null = null;

/** Browsers only allow sound after the user has clicked the page once: call this on any click. */
export function unlockAudio() {
  try {
    ctx = ctx ?? new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    /* no audio support */
  }
}

function beep(start: number, freq: number, dur: number, vol: number, type: OscillatorType = "square") {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(vol, start + 0.02);
  gain.gain.setValueAtTime(vol, start + dur - 0.03);
  gain.gain.linearRampToValueAtTime(0, start + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + dur + 0.01);
}

/** level 1 = chime, 2 = alarm clock, 3 = urgent. */
export function playAlarm(level: number) {
  unlockAudio();
  if (!ctx) return;
  const t0 = ctx.currentTime + 0.05;
  if (level <= 1) {
    for (let i = 0; i < 3; i++) {
      beep(t0 + i * 0.9, 880, 0.22, 0.25, "sine");
      beep(t0 + i * 0.9 + 0.25, 1320, 0.32, 0.25, "sine");
    }
  } else if (level === 2) {
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) beep(t0 + i + j * 0.13, 1000, 0.08, 0.35);
  } else {
    for (let i = 0; i < 24; i++) beep(t0 + i * 0.3, i % 2 ? 1400 : 900, 0.22, 0.4, "sawtooth");
  }
}

export type Schedule = ScheduleTimes;
export const WARN_COUNT = 3;
export const WARN_GAP_MIN = 10;

function weekday(timezone: string) {
  const w = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short" }).format(new Date());
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(w);
}

/**
 * While this tab is open: at each report time, and then every 10 minutes (3 warnings in total),
 * play an alarm, show a desktop notification and blink the tab title – until the report is sent.
 */
export function useWebReminders(opts: {
  enabled: boolean;
  schedule: Schedule | null;
  isSent: (slot: Slot) => boolean;
  onWarn: (slot: Slot, n: number) => void;
}) {
  const latest = useRef(opts);
  latest.current = opts;

  useEffect(() => {
    if (!opts.enabled || !opts.schedule) return;
    const schedule = opts.schedule;
    let blink: ReturnType<typeof setInterval> | null = null;
    const baseTitle = document.title;

    function flashTitle(text: string) {
      if (blink) clearInterval(blink);
      let on = false;
      blink = setInterval(() => {
        if (!document.hidden) {
          // The employee is looking at the page now: stop blinking.
          clearInterval(blink!);
          blink = null;
          document.title = baseTitle;
          return;
        }
        on = !on;
        document.title = on ? text : baseTitle;
      }, 900);
    }

    function check() {
      if (weekday(schedule.timezone) === 0) return; // Sunday off
      const { day, minutes } = nowInZone(schedule.timezone);
      const windows = slotWindows(schedule);
      SLOT_ORDER.forEach((slot) => {
        // Warnings start at the reminder time and stop when the report window closes.
        const from = toMinutes(schedule[REMIND_KEY[slot]]);
        const until = windows[slot].close;
        if (minutes < from || minutes >= until || latest.current.isSent(slot)) return;
        const due = Math.min(WARN_COUNT, 1 + Math.floor((minutes - from) / WARN_GAP_MIN));
        const k = `wp-warned-${day}-${slot}`;
        const fired = Number(localStorage.getItem(k) || 0);
        if (due <= fired) return;
        localStorage.setItem(k, String(due));

        const final = due >= WARN_COUNT;
        const label = slot === "START" ? "morning" : slot === "MID" ? "mid-day" : "end-of-day";
        playAlarm(due);
        if ("Notification" in window && Notification.permission === "granted") {
          const n = new Notification(final ? `🚨 FINAL WARNING – ${label} report` : `🔔 Warning ${due} of ${WARN_COUNT} – ${label} report`, {
            body: `Your ${label} report is not sent yet. Click to write it now.`,
            requireInteraction: true,
            tag: `workping-${slot}`,
          });
          n.onclick = () => {
            window.focus();
            n.close();
          };
        }
        flashTitle(final ? "🚨 REPORT OVERDUE" : "🔔 Report due!");
        latest.current.onWarn(slot, due);
      });
    }

    check();
    const t = setInterval(check, 20000);
    return () => {
      clearInterval(t);
      if (blink) clearInterval(blink);
      document.title = baseTitle;
    };
  }, [opts.enabled, opts.schedule]);
}
