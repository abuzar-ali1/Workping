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

// A soft bell note: gentle start, long natural fade-out. Low notes only, so it always sounds calm.
function bell(start: number, freq: number, dur: number, vol: number) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(vol, start + 0.06);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

/** Both styles are peaceful: soft = very quiet low bell, normal = calm ding-dong chime. */
export type AlarmStyle = "soft" | "normal";
export const ALARM_STYLES: { value: AlarmStyle; label: string; hint: string }[] = [
  { value: "soft", label: "🌙 Soft", hint: "Very quiet bell" },
  { value: "normal", label: "🔔 Normal", hint: "Calm chime" },
];
const STYLE_KEY = "wp-alarm-style";

export function getAlarmStyle(): AlarmStyle {
  try {
    return localStorage.getItem(STYLE_KEY) === "soft" ? "soft" : "normal";
  } catch {
    return "normal";
  }
}

export function setAlarmStyle(v: AlarmStyle) {
  try {
    localStorage.setItem(STYLE_KEY, v);
  } catch {
    /* storage blocked */
  }
}

// Same notes as the Chrome extension, so the sound is the same everywhere.
const NOTES: Record<AlarmStyle, { notes: number[]; gap: number; dur: number; vol: number }> = {
  soft: { notes: [330, 392, 523], gap: 0.45, dur: 1.8, vol: 0.07 }, // E4 G4 C5
  normal: { notes: [392, 523], gap: 0.5, dur: 1.6, vol: 0.13 }, // G4 C5
};

/** All 3 reminders play exactly the same calm sound (the level is ignored on purpose). */
export function playAlarm(_level: number, style: AlarmStyle = getAlarmStyle()) {
  unlockAudio();
  if (!ctx) return;
  const t0 = ctx.currentTime + 0.05;
  const s = NOTES[style] ?? NOTES.normal;
  s.notes.forEach((f, j) => bell(t0 + j * s.gap, f, s.dur, s.vol));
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
        // Hard limit: never more than 3 sounds per report per day (even with several WorkPing tabs open).
        const sk = `wp-sounds-${day}-${slot}`;
        const played = Number(localStorage.getItem(sk) || 0);
        if (played < WARN_COUNT) {
          localStorage.setItem(sk, String(played + 1));
          playAlarm(due);
        }
        if ("Notification" in window && Notification.permission === "granted") {
          const n = new Notification(final ? `🔔 Last reminder – ${label} report` : `🔔 Reminder ${due} of ${WARN_COUNT} – ${label} report`, {
            body: `Your ${label} report is not sent yet. Click to write it now.`,
            requireInteraction: true,
            // A new tag for each warning, so warnings 2 and 3 show up again instead of quietly replacing the first.
            // silent: only our own calm chime plays, never the computer's own (often sharp) notification sound.
            tag: `workping-${slot}-${due}`,
            silent: true,
          });
          n.onclick = () => {
            window.focus();
            n.close();
          };
        }
        flashTitle("🔔 Report due");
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
