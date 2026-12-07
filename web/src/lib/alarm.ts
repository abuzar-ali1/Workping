"use client";
// In-page alarm + reminders (laptops without the extension, and phones while the WorkPing app is open). Used only when the WorkPing Chrome extension is NOT installed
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

// THE WorkPing alarm (sound #11 on the sound test page): a clear two-tone chime (A5 then E6), 3 times.
// The same sound for every employee and all 3 warnings. It repeats for 30 seconds, or until the employee
// taps / clicks anywhere, presses a key, or the report is sent.
export const ALARM_SECONDS = 30;
const CYCLE = 3; // one chime pattern every 3 seconds -> 10 times in 30 seconds

let nodes: OscillatorNode[] = [];
let endTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<(playing: boolean) => void>();
let playing = false;
function setPlaying(v: boolean) {
  playing = v;
  listeners.forEach((f) => f(v));
}
/** Get told when the alarm starts / stops (for a "Stop alarm" button). Returns an unsubscribe function. */
export function onAlarmChange(f: (playing: boolean) => void) {
  listeners.add(f);
  f(playing);
  return () => void listeners.delete(f);
}
export const isAlarmPlaying = () => playing;

function tone(start: number, freq: number, dur: number, vol: number) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(vol, start + 0.02);
  gain.gain.setValueAtTime(vol, start + dur - 0.03);
  gain.gain.linearRampToValueAtTime(0, start + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + dur + 0.01);
  nodes.push(osc);
}

function chime(t0: number) {
  for (let i = 0; i < 3; i++) {
    tone(t0 + i * 0.9, 880, 0.22, 0.25);
    tone(t0 + i * 0.9 + 0.25, 1320, 0.32, 0.25);
  }
}

/** Stop the alarm right away. */
export function stopAlarm() {
  for (const n of nodes) {
    try {
      n.stop();
    } catch {
      /* already stopped */
    }
  }
  nodes = [];
  if (endTimer) clearTimeout(endTimer);
  endTimer = null;
  if (playing) setPlaying(false);
}

/** Play the alarm: the chime over and over for `seconds` (30 by default), until stopAlarm() is called. */
export function playAlarm(seconds = ALARM_SECONDS) {
  stopAlarm();
  unlockAudio();
  if (!ctx) return;
  const t0 = ctx.currentTime + 0.05;
  const times = Math.max(1, Math.round(seconds / CYCLE));
  for (let i = 0; i < times; i++) chime(t0 + i * CYCLE);
  setPlaying(true);
  endTimer = setTimeout(stopAlarm, times * CYCLE * 1000);
}

/** Play the alarm and stop it as soon as the person taps, clicks or presses a key anywhere on the page. */
export function playAlarmUntilTouched() {
  playAlarm();
  const off = () => {
    stopAlarm();
    window.removeEventListener("pointerdown", off, true);
    window.removeEventListener("keydown", off, true);
  };
  // Wait a moment so the tap that may have caused this doesn't stop it straight away.
  setTimeout(() => {
    window.addEventListener("pointerdown", off, true);
    window.addEventListener("keydown", off, true);
  }, 300);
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
 * play the alarm (30 s or until touched), show a notification and blink the tab title – until the report is sent.
 */
export function useWebReminders(opts: {
  enabled: boolean;
  /** false when this device already gets the same warning as a phone notification from the server (no double pop-up). */
  osNotify?: boolean;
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
          playAlarmUntilTouched();
        }
        if (latest.current.osNotify !== false && "Notification" in window && Notification.permission === "granted") {
          const n = new Notification(final ? `🔔 Last reminder – ${label} report` : `🔔 Reminder ${due} of ${WARN_COUNT} – ${label} report`, {
            body: `Your ${label} report is not sent yet. Click to write it now.`,
            requireInteraction: true,
            // A new tag for each warning, so warnings 2 and 3 show up again instead of quietly replacing the first.
            // silent: only the WorkPing alarm plays, never the computer's own (often sharp) notification sound.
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
