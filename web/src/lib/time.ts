export type Slot = "START" | "MID" | "END";

export const SLOT_LABEL: Record<Slot, string> = {
  START: "Start-of-Day Report",
  MID: "Mid-Day Report",
  END: "End-of-Day Report",
};

export const SLOT_EMOJI: Record<Slot, string> = { START: "🌅", MID: "☀️", END: "🌙" };

/** Current date (YYYY-MM-DD) and minutes-since-midnight in the given time zone. */
export function nowInZone(timezone: string, date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return {
    day: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

/** The moment when the clock in `timezone` shows HH:MM on the given day (YYYY-MM-DD). */
export function zonedTime(day: string, hhmm: string, timezone: string) {
  const [y, mo, d] = day.split("-").map(Number);
  const [h, m] = hhmm.split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, m);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(guess)).map((x) => [x.type, x.value])
  );
  const offset = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - guess;
  return new Date(guess - offset);
}

export function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export type ScheduleTimes = {
  timezone: string;
  startTime: string; // morning reminder = morning window opens
  midTime: string; // mid-day reminder
  endTime: string; // end-of-day reminder
  midOpen: string; // morning window closes, mid-day window opens
  endOpen: string; // mid-day window closes, end-of-day window opens
  dayClose: string; // end-of-day window closes
};

export const SLOT_ORDER: Slot[] = ["START", "MID", "END"];
export const REMIND_KEY = { START: "startTime", MID: "midTime", END: "endTime" } as const;

/** Each report's window in minutes since midnight: [open, close). */
export function slotWindows(s: ScheduleTimes): Record<Slot, { open: number; close: number; openAt: string; closeAt: string }> {
  return {
    START: { open: toMinutes(s.startTime), close: toMinutes(s.midOpen), openAt: s.startTime, closeAt: s.midOpen },
    MID: { open: toMinutes(s.midOpen), close: toMinutes(s.endOpen), openAt: s.midOpen, closeAt: s.endOpen },
    END: { open: toMinutes(s.endOpen), close: toMinutes(s.dayClose), openAt: s.endOpen, closeAt: s.dayClose },
  };
}

/** The only report that can be written right now, or null when no window is open (e.g. night). */
export function openSlot(s: ScheduleTimes, minutes = nowInZone(s.timezone).minutes): Slot | null {
  const w = slotWindows(s);
  return SLOT_ORDER.find((slot) => minutes >= w[slot].open && minutes < w[slot].close) ?? null;
}

/** Checks the admin's times make sense: windows in order and each reminder inside its own window. */
export function scheduleProblem(s: ScheduleTimes): string | null {
  const m = (x: string) => toMinutes(x);
  if (!(m(s.startTime) < m(s.midOpen) && m(s.midOpen) < m(s.endOpen) && m(s.endOpen) < m(s.dayClose)))
    return "Times must be in order: morning start < mid-day opens < end-of-day opens < day closes.";
  if (!(m(s.midTime) >= m(s.midOpen) && m(s.midTime) < m(s.endOpen))) return "The mid-day reminder must be inside the mid-day window.";
  if (!(m(s.endTime) >= m(s.endOpen) && m(s.endTime) < m(s.dayClose))) return "The end-of-day reminder must be inside the end-of-day window.";
  return null;
}

export function to12h(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Message shown when someone tries a report outside its window. */
export function closedMessage(slot: Slot, s: ScheduleTimes, minutes = nowInZone(s.timezone).minutes) {
  const w = slotWindows(s)[slot];
  const name = SLOT_LABEL[slot];
  const open = openSlot(s, minutes);
  const when = `${to12h(w.openAt)} – ${to12h(w.closeAt)}`;
  if (minutes < w.open) return `The ${name} opens at ${to12h(w.openAt)} (allowed ${when}).`;
  return `The ${name} is closed (allowed ${when}).${open ? ` Right now you can only send the ${SLOT_LABEL[open]}.` : ""}`;
}

export function prettyDate(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** The exact text posted to WhatsApp (uses WhatsApp *bold* formatting).
 *  No name and no emojis in the message; the date is shown only on the morning (first) report of the day. */
export function buildWhatsAppMessage(opts: { slot: Slot; day: string; body: string }) {
  return [
    `*${SLOT_LABEL[opts.slot]}*`,
    ...(opts.slot === "START" ? [`*Date:* ${prettyDate(opts.day)}`] : []),
    "",
    stripEmojis(opts.body),
  ].join("\n");
}

/** Removes emojis (and the invisible joiners/variation marks they use), keeping normal text and "•" bullets. */
export function stripEmojis(text: string) {
  return text
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}‍️⃣]/gu, "")
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, " ").trimEnd())
    .join("\n")
    .trim();
}
