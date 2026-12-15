// WorkPing extension background (service worker).
// 1) Handles requests from the web app: PING, STATUS, SEND_REPORT, REPORT_DONE.
// 2) Report reminders: at each report time it plays an alarm sound, shows a desktop notification
//    and pops the report window up over whatever the employee is doing (any tab, any window).
//    If the report is not sent, it warns again: exactly 3 warnings in total (10 minutes apart by default),
//    each with the WorkPing alarm (a clear two-tone chime) ringing for 5 seconds or until the employee cancels it
//    (clicks the notification or the report page). After the 3rd warning there are no more warnings or sounds. It stops as soon as that report is sent (or scheduled).
// 3) Scheduled reports: sends a report the employee scheduled at its time, through their own WhatsApp Web.

const DEFAULTS = {
  appUrl: "http://localhost:3000",
  openWindow: true,
  workDays: [1, 2, 3, 4, 5, 6], // Mon–Sat
  sound: true,
  warnCount: 3,
  warnGapMin: 10,
};
const WA_URL = "https://web.whatsapp.com/";
const SLOT_ORDER = ["START", "MID", "END"];
const SLOTS = {
  START: { key: "startTime", name: "Morning report", title: "🌅 Morning report", body: "Good morning! Tell your team what you'll work on today." },
  MID: { key: "midTime", name: "Mid-day report", title: "☀️ Mid-day report", body: "Quick update: what have you done so far today?" },
  END: { key: "endTime", name: "End-of-day report", title: "🌙 End-of-day report", body: "Wrap up: what did you complete today?" },
};
const FALLBACK_SCHEDULE = {
  timezone: "Asia/Karachi", startTime: "09:30", midTime: "13:30", endTime: "17:30",
  midOpen: "13:00", endOpen: "16:00", dayClose: "23:00",
};
// When each report window closes (after that, the report can no longer be sent, so no more warnings).
const CLOSE_KEY = { START: "midOpen", MID: "endOpen", END: "dayClose" };
const windowClose = (schedule, slot) => schedule[CLOSE_KEY[slot]] || FALLBACK_SCHEDULE[CLOSE_KEY[slot]];
const windowOpen = (schedule, slot) => (slot === "START" ? schedule.startTime : windowClose(schedule, SLOT_ORDER[SLOT_ORDER.indexOf(slot) - 1]));
const isOpenNow = (schedule, slot) => {
  const t = today(schedule.timezone);
  const now = Date.now();
  return now >= t.at(windowOpen(schedule, slot)) && now < t.at(windowClose(schedule, slot));
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getConfig() {
  const c = await chrome.storage.sync.get(DEFAULTS);
  c.appUrl = (c.appUrl || DEFAULTS.appUrl).replace(/\/+$/, "");
  c.warnCount = 3; // always exactly 3 warnings – never more
  c.warnGapMin = Math.min(30, Math.max(2, Number(c.warnGapMin) || 10));
  return c;
}

/* ------------------------------------------------------------------ */
/* WhatsApp Web tab helpers                                            */
/* ------------------------------------------------------------------ */

async function findWaTab() {
  const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
  return tabs[0] || null;
}

async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "WA_PING" });
    return true;
  } catch {
    // Tab was open before the extension was installed: inject the script now.
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["whatsapp.js"] });
      await sleep(300);
      await chrome.tabs.sendMessage(tabId, { type: "WA_PING" });
      return true;
    } catch {
      return false;
    }
  }
}

async function waitForTabComplete(tabId, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return false;
    if (tab.status === "complete") return true;
    await sleep(400);
  }
  return false;
}

async function waStatus() {
  const tab = await findWaTab();
  if (!tab) return { state: "NOT_OPEN" };
  if (!(await ensureContentScript(tab.id))) return { state: "LOADING" };
  try {
    return await chrome.tabs.sendMessage(tab.id, { type: "WA_STATUS" });
  } catch {
    return { state: "LOADING" };
  }
}

async function sendReport(payload, senderTab) {
  if (!payload || typeof payload.groupName !== "string" || typeof payload.message !== "string" || !payload.groupName.trim()) {
    return { ok: false, code: "FAILED", error: "Missing group name or message." };
  }

  let tab = await findWaTab();
  if (!tab) {
    // Open WhatsApp Web in a new tab (in a normal window, even if the report was written in the reminder popup).
    const normal = senderTab ? await chrome.windows.get(senderTab.windowId).catch(() => null) : null;
    tab = await chrome.tabs.create({
      url: WA_URL,
      active: true,
      ...(normal && normal.type === "normal" ? { windowId: senderTab.windowId, index: senderTab.index + 1 } : {}),
    });
  } else {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  }

  await waitForTabComplete(tab.id, 30000);

  let ready = false;
  for (let i = 0; i < 20 && !ready; i++) {
    ready = await ensureContentScript(tab.id);
    if (!ready) await sleep(500);
  }
  if (!ready) return { ok: false, code: "TIMEOUT", error: "Could not connect to the WhatsApp Web tab. Reload it and try again." };

  let result;
  try {
    result = await chrome.tabs.sendMessage(tab.id, { type: "WA_SEND", payload });
  } catch (e) {
    result = { ok: false, code: "FAILED", error: "WhatsApp tab closed or reloaded while sending." };
  }

  // After a successful send, go back to the WorkPing tab. If not logged in, stay on WhatsApp so they can scan the QR.
  if (result && result.ok && result.mode === "SENT" && senderTab) {
    await chrome.tabs.update(senderTab.id, { active: true }).catch(() => {});
    await chrome.windows.update(senderTab.windowId, { focused: true }).catch(() => {});
  }
  return result || { ok: false, code: "FAILED", error: "No response from WhatsApp tab." };
}

/* ------------------------------------------------------------------ */
/* Messages from the web app (via bridge.js)                           */
/* ------------------------------------------------------------------ */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only accept requests from our own content scripts on the WorkPing app.
  if (sender.id !== chrome.runtime.id || !sender.tab || isExtensionPage(sender)) return false;

  (async () => {
    const { appUrl } = await getConfig();
    const fromApp = msg.appOrigin === new URL(appUrl).origin;
    if (!fromApp && !(msg.appOrigin || "").startsWith("http://localhost:")) {
      return { ok: false, code: "FAILED", error: `This page (${msg.appOrigin}) is not your WorkPing app. Set the app address in the extension options.` };
    }
    switch (msg.type) {
      case "PING":
        return { version: chrome.runtime.getManifest().version };
      case "STATUS":
        return waStatus();
      case "SEND_REPORT":
        return sendReport(msg.payload, sender.tab);
      case "REPORT_DONE":
        return markDone(msg.payload);
      case "SCHEDULE_SYNC":
        return syncScheduled();
      case "STOP_ALARM": // the employee tapped the warning / report page: cancel the alarm
        stopSound();
        return { ok: true };
      default:
        return { ok: false, code: "FAILED", error: "Unknown request." };
    }
  })().then(sendResponse, (e) => sendResponse({ ok: false, code: "FAILED", error: String(e?.message || e) }));
  return true;
});

/* ------------------------------------------------------------------ */
/* Time helpers                                                        */
/* ------------------------------------------------------------------ */

function zoneParts(ts, timeZone) {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short",
    }).formatToParts(new Date(ts)).map((x) => [x.type, x.value])
  );
}

// Offset (ms) between UTC and the given time zone at a moment.
function tzOffset(ts, timeZone) {
  const p = zoneParts(ts, timeZone);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ts;
}

// Today's date (YYYY-MM-DD), weekday (0=Sun) and the timestamp of HH:MM today, in the company time zone.
function today(timeZone) {
  const p = zoneParts(Date.now(), timeZone);
  return {
    day: `${p.year}-${p.month}-${p.day}`,
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
    at(hhmm) {
      const [h, m] = hhmm.split(":").map(Number);
      const guess = Date.UTC(+p.year, +p.month - 1, +p.day, h, m);
      return guess - tzOffset(guess, timeZone);
    },
  };
}

// Next moment when the clock in `timeZone` shows HH:MM on a work day.
function nextOccurrence(hhmm, timeZone, workDays) {
  const [h, m] = hhmm.split(":").map(Number);
  const now = Date.now();
  for (let add = 0; add < 8; add++) {
    const p = zoneParts(now + add * 86400000, timeZone);
    const guess = Date.UTC(+p.year, +p.month - 1, +p.day, h, m);
    const ts = guess - tzOffset(guess, timeZone);
    const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
    if (ts > now + 5000 && workDays.includes(weekday)) return ts;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Reminder state: which reports are done today, how many warnings     */
/* ------------------------------------------------------------------ */

async function getSchedule(cfg, { fresh = false } = {}) {
  if (fresh) {
    try {
      const res = await fetch(`${cfg.appUrl}/api/schedule`, { cache: "no-store" });
      if (res.ok) {
        const schedule = await res.json();
        await chrome.storage.local.set({ schedule, scheduleFetchedAt: Date.now() });
        checkForUpdate(cfg, schedule.latestExtension);
        return schedule;
      }
    } catch {
      /* server not reachable: use the last known times */
    }
  }
  return (await chrome.storage.local.get("schedule")).schedule || FALLBACK_SCHEDULE;
}

// When the server has a newer extension, tell the employee (at most once a day) how to update.
function olderThan(a, b) {
  const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0);
  return false;
}
async function checkForUpdate(cfg, latest) {
  const mine = chrome.runtime.getManifest().version;
  if (!latest || !olderThan(mine, latest)) return;
  const day = new Date().toISOString().slice(0, 10);
  const { updateNotified } = await chrome.storage.local.get("updateNotified");
  if (updateNotified === day) return;
  await chrome.storage.local.set({ updateNotified: day });
  chrome.notifications.create("update-extension", {
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "🔄 Please update your WorkPing extension",
    message: `You have v${mine}, the new one is v${latest}. Click here to download it, then replace the folder and click reload on chrome://extensions.`,
    contextMessage: "WorkPing",
    requireInteraction: true,
    silent: true,
  });
}

async function getState(day) {
  const { rem } = await chrome.storage.local.get("rem");
  if (rem && rem.day === day) return rem;
  return { day, done: {}, warned: {}, sounds: {} };
}
// Saving never lowers a count: if another part saved a higher reminder/sound count meanwhile, the higher one wins.
async function saveState(rem) {
  const { rem: old } = await chrome.storage.local.get("rem");
  if (old && old.day === rem.day) {
    for (const k of ["warned", "sounds"]) {
      rem[k] = rem[k] || {};
      for (const [slot, v] of Object.entries(old[k] || {})) rem[k][slot] = Math.max(rem[k][slot] || 0, v);
    }
    for (const [slot, v] of Object.entries(old.done || {})) if (v) rem.done[slot] = true;
  }
  await chrome.storage.local.set({ rem });
}

// HARD LIMIT: at most 3 sounds per report per day, whatever happens (admin changes a time, Chrome restarts,
// a scheduled send fails, an alarm fires twice...). After the 3rd sound that report stays silent until tomorrow.
const MAX_SOUNDS = 3;
let soundLock = Promise.resolve();
function playReminderSound(slot, cfg) {
  soundLock = soundLock.then(async () => {
    if (!cfg.sound) return;
    if ((await serverReports(cfg))?.remindersOn === false) return; // the employee turned alarms off
    const schedule = await getSchedule(cfg);
    const rem = await getState(today(schedule.timezone).day);
    rem.sounds = rem.sounds || {};
    if ((rem.sounds[slot] || 0) >= MAX_SOUNDS) return; // already played 3 times today: stay silent
    rem.sounds[slot] = (rem.sounds[slot] || 0) + 1;
    await saveState(rem);
    await playSound();
  }).catch(() => {});
  return soundLock;
}

// Today's reports of the employee from the WorkPing server (works if they are logged in to WorkPing in this Chrome).
async function serverReports(cfg) {
  try {
    const res = await fetch(`${cfg.appUrl}/api/reports`, { cache: "no-store", credentials: "include" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// "OFF" (the employee turned alarms off on My Report), "SENT", "SCHEDULED" (it goes out by itself) or null.
async function slotOnServer(cfg, slot) {
  const data = await serverReports(cfg);
  if (data?.remindersOn === false) return "OFF";
  const list = data?.reports || [];
  if (list.some((r) => r.slot === slot && r.status === "SENT")) return "SENT";
  if (list.some((r) => r.slot === slot && r.status === "SCHEDULED")) return "SCHEDULED";
  return null;
}

/* ------------------------------------------------------------------ */
/* Scheduled reports: sent by this extension at the time the employee  */
/* picked, through their own WhatsApp Web.                             */
/* ------------------------------------------------------------------ */

// No internet at the scheduled time? Try again every minute, for up to this long. Once the internet is back
// the report goes out and WorkPing records the real time it was sent.
const RETRY_EVERY_MS = 60 * 1000;
const RETRY_FOR_MS = 6 * 60 * 60 * 1000;

// Results that couldn't be told to WorkPing yet (the internet dropped right after sending), by report id.
// They are sent again every minute, and a report with a result waiting here is never sent a second time.
async function pendingResults() {
  return (await chrome.storage.local.get("pendingResults")).pendingResults || {};
}

async function tellServer(cfg, id, result) {
  try {
    const res = await fetch(`${cfg.appUrl}/api/reports/${id}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(result),
    });
    // 4xx (e.g. the report was deleted): nothing more to do. 5xx / no answer: try again later.
    return res.ok || (res.status >= 400 && res.status < 500);
  } catch {
    return false;
  }
}

async function saveResult(cfg, id, result) {
  if (await tellServer(cfg, id, result)) return;
  const pending = await pendingResults();
  pending[id] = result;
  await chrome.storage.local.set({ pendingResults: pending });
  await chrome.alarms.create("flush-results", { when: Date.now() + RETRY_EVERY_MS });
}

async function flushResults() {
  const cfg = await getConfig();
  const pending = await pendingResults();
  for (const [id, result] of Object.entries(pending)) {
    if (await tellServer(cfg, id, result)) delete pending[id];
  }
  await chrome.storage.local.set({ pendingResults: pending });
  if (Object.keys(pending).length) await chrome.alarms.create("flush-results", { when: Date.now() + RETRY_EVERY_MS });
}

// Plans another try for a scheduled report that couldn't go out (no internet). Tells the employee once.
async function retryLater(id, why) {
  const key = `retry-${id}`;
  const first = (await chrome.storage.local.get(key))[key] || Date.now();
  if (Date.now() - first > RETRY_FOR_MS) {
    await chrome.storage.local.remove(key);
    return;
  }
  await chrome.storage.local.set({ [key]: first });
  await chrome.alarms.create(`send-${id}`, { when: Date.now() + RETRY_EVERY_MS });
  if (!(await chrome.storage.local.get(`told-${id}`))[`told-${id}`]) {
    await chrome.storage.local.set({ [`told-${id}`]: true });
    chrome.notifications.create(`sched-${id}`, {
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "⏳ Scheduled report is waiting for the internet",
      message: `${why} It will be sent automatically as soon as you're back online. Keep Chrome open.`,
      contextMessage: "WorkPing",
      priority: 1,
    });
  }
}

async function forgetRetry(id) {
  await chrome.storage.local.remove([`retry-${id}`, `told-${id}`]);
}

// Make one alarm per scheduled report of today (and remove alarms of cancelled ones).
async function syncScheduled() {
  const cfg = await getConfig();
  if (Object.keys(await pendingResults()).length) await flushResults();
  const data = await serverReports(cfg);
  if (!data) return { ok: false };
  const pending = await pendingResults();
  const want = new Map();
  for (const r of data.reports || []) {
    if (r.status === "SCHEDULED" && r.scheduledFor && !pending[r.id]) want.set(`send-${r.id}`, Math.max(Date.parse(r.scheduledFor), Date.now() + 2000));
  }
  for (const a of await chrome.alarms.getAll()) {
    if (a.name.startsWith("send-") && !want.has(a.name)) await chrome.alarms.clear(a.name);
  }
  for (const [name, when] of want) await chrome.alarms.create(name, { when });
  return { ok: true, count: want.size };
}

const sendingNow = new Set();
async function sendScheduled(id) {
  if (sendingNow.has(id)) return;
  sendingNow.add(id);
  try {
    const cfg = await getConfig();
    // Already sent, only waiting to tell WorkPing: never send it twice.
    if ((await pendingResults())[id]) return flushResults();
    if (!navigator.onLine) return retryLater(id, "There's no internet right now.");
    const data = await serverReports(cfg);
    if (!data) return retryLater(id, "WorkPing can't be reached (no internet?).");
    const r = (data?.reports || []).find((x) => x.id === id);
    if (!r || r.status !== "SCHEDULED") return forgetRetry(id); // cancelled, already sent, replaced, or its time window closed

    const [prev] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
    const result = await sendReport({ groupName: r.groupName, message: r.finalMessage, autoSend: data.autoSend !== false }, null);
    // WhatsApp Web didn't load (usually the internet dropped): try again in a minute instead of giving up.
    if (!result?.ok && (result?.code === "TIMEOUT" || !navigator.onLine)) return retryLater(id, "WhatsApp Web couldn't load.");
    await forgetRetry(id);

    // sentAt = the moment it really went out, even if WorkPing only hears about it later.
    await saveResult(cfg, id, result && result.ok
      ? { status: "SENT", sentAt: new Date().toISOString() }
      : { status: "FAILED", error: (result && result.code) || "FAILED" });

    const name = SLOTS[r.slot]?.name || "Report";
    if (result && result.ok) {
      // Put the employee back where they were.
      if (result.mode === "SENT" && prev) {
        await chrome.tabs.update(prev.id, { active: true }).catch(() => {});
        await chrome.windows.update(prev.windowId, { focused: true }).catch(() => {});
      }
      await markDone({ slots: [r.slot] });
      chrome.notifications.create(`sched-${id}`, {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: result.mode === "TYPED" ? `${name}: press Enter in WhatsApp` : `✅ Scheduled ${name.toLowerCase()} sent`,
        message: result.mode === "TYPED" ? `Your scheduled report is typed in "${r.groupName}". Press Enter in WhatsApp to send it.` : `Sent to "${r.groupName}" from your WhatsApp.`,
        contextMessage: "WorkPing",
        requireInteraction: result.mode === "TYPED",
        priority: 1,
      });
    } else {
      const why =
        result?.code === "NOT_LOGGED_IN" ? "WhatsApp Web is not logged in. Scan the QR code, then send it from WorkPing."
          : result?.code === "GROUP_NOT_FOUND" ? `The group "${r.groupName}" was not found in your WhatsApp.`
            : "WhatsApp Web did not respond. Send it from WorkPing.";
      chrome.notifications.create(`sched-${id}`, {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: `❌ Scheduled ${name.toLowerCase()} was NOT sent`,
        message: why,
        contextMessage: "WorkPing",
        requireInteraction: true,
        priority: 2,
        silent: true,
      });
      await playReminderSound(r.slot, cfg); // counts toward the 3-sound limit
      await openReportWindow(r.slot, 0, cfg.warnCount, cfg); // the report page offers "Send it now"
    }
  } finally {
    sendingNow.delete(id);
  }
}

async function markDone(payload) {
  const slots = (Array.isArray(payload?.slots) ? payload.slots : [payload?.slot]).filter((s) => SLOTS[s]);
  if (!slots.length) return { ok: false };
  const cfg = await getConfig();
  const schedule = await getSchedule(cfg);
  const rem = await getState(today(schedule.timezone).day);
  for (const slot of slots) {
    if (rem.done[slot]) continue;
    rem.done[slot] = true;
    await chrome.alarms.clear(`warn-${slot}`);
    await clearSlotNotifications(slot);
  }
  await saveState(rem);
  stopSound();
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Scheduling                                                          */
/* ------------------------------------------------------------------ */

async function scheduleReminders() {
  const cfg = await getConfig();
  const schedule = await getSchedule(cfg, { fresh: true });

  for (const [slot, info] of Object.entries(SLOTS)) {
    const when = nextOccurrence(schedule[info.key], schedule.timezone, cfg.workDays);
    if (when) await chrome.alarms.create(`slot-${slot}`, { when });
  }
  // Refresh the schedule every 30 minutes in case the admin changes times.
  await chrome.alarms.create("refresh-schedule", { periodInMinutes: 30 });

  await catchUp(cfg, schedule);
  await syncScheduled();
}

// If Chrome was closed (or the computer asleep) at report time, start / continue the warnings now.
async function catchUp(cfg, schedule) {
  const t = today(schedule.timezone);
  if (!cfg.workDays.includes(t.weekday)) return;
  const rem = await getState(t.day);
  const now = Date.now();

  for (let i = 0; i < SLOT_ORDER.length; i++) {
    const slot = SLOT_ORDER[i];
    const from = t.at(schedule[SLOTS[slot].key]);
    const until = t.at(windowClose(schedule, slot));
    if (now < from || now >= until) continue;
    if (rem.done[slot] || (rem.warned[slot] || 0) >= cfg.warnCount) continue;
    if (await chrome.alarms.get(`warn-${slot}`)) continue;
    await chrome.alarms.create(`warn-${slot}`, { when: now + 3000 });
  }
}

// Fire the next warning for a slot (if the report is still not sent) and plan the one after it.
async function warn(slot) {
  const cfg = await getConfig();
  const schedule = await getSchedule(cfg);
  const t = today(schedule.timezone);
  const rem = await getState(t.day);
  if (rem.done[slot]) return;
  if (!cfg.workDays.includes(t.weekday) || !isOpenNow(schedule, slot)) {
    await chrome.alarms.clear(`warn-${slot}`); // window closed: this report can no longer be sent
    return;
  }

  const onServer = await slotOnServer(cfg, slot);
  if (onServer === "OFF") {
    await chrome.alarms.clear(`warn-${slot}`); // alarms are off: no sound, notification or popup
    return;
  }
  if (onServer === "SENT") {
    rem.done[slot] = true;
    await saveState(rem);
    return;
  }
  if (onServer === "SCHEDULED") return; // it goes out by itself at its time; if that fails, the employee is alerted then

  const n = (rem.warned[slot] || 0) + 1;
  if (n > cfg.warnCount) return;
  rem.warned[slot] = n;
  await saveState(rem);

  await remind(slot, n, cfg.warnCount, cfg);

  if (n < cfg.warnCount) {
    await chrome.alarms.create(`warn-${slot}`, { when: Date.now() + cfg.warnGapMin * 60000 });
  }
}

/* ------------------------------------------------------------------ */
/* The reminder itself: sound + notification + popup window            */
/* ------------------------------------------------------------------ */

// quiet = no sound (used after a snooze). test = the Test buttons in settings (they don't count toward the limit).
async function remind(slot, n, total, cfg, quiet = false, test = false) {
  cfg = cfg || (await getConfig());
  const info = SLOTS[slot];
  const final = n >= total;
  const tag = final ? `🔔 Last reminder (${n} of ${total})` : n > 1 ? `🔔 Reminder ${n} of ${total}` : `🔔 Reminder 1 of ${total}`;

  await clearSlotNotifications(slot);
  chrome.notifications.create(`remind-${slot}-${n}-${Date.now()}`, {
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: `${tag} · ${info.name}`,
    message: final
      ? `Your ${info.name.toLowerCase()} is still not sent. This is the last reminder – please send it when you can.`
      : n > 1
        ? `You haven't sent your ${info.name.toLowerCase()} yet. ${info.body}`
        : info.body,
    contextMessage: "WorkPing",
    requireInteraction: true,
    priority: 2,
    silent: true, // no system ding: only the WorkPing alarm plays
    buttons: [{ title: "✍️ Write report now" }, { title: `⏰ Snooze ${Math.min(5, cfg.warnGapMin)} min` }],
  });

  if (test) { if (cfg.sound) playSound(); }
  else if (!quiet) await playReminderSound(slot, cfg);
  await openReportWindow(slot, n, total, cfg); // always pop up the report window
  await flashChrome();
}

async function openReportWindow(slot, n, total, cfg) {
  const url = n > 0 ? `${cfg.appUrl}/?slot=${slot}&warn=${n}&of=${total}` : `${cfg.appUrl}/?slot=${slot}`;
  const { popupWinId } = await chrome.storage.session.get("popupWinId");
  if (popupWinId) {
    const win = await chrome.windows.get(popupWinId, { populate: true }).catch(() => null);
    if (win && win.tabs && win.tabs[0]) {
      await chrome.tabs.update(win.tabs[0].id, { url });
      await chrome.windows.update(popupWinId, { focused: true, state: "normal", drawAttention: true });
      return;
    }
  }
  const win = await chrome.windows.create({ url, type: "popup", width: 600, height: 820, focused: true });
  await chrome.storage.session.set({ popupWinId: win.id });
}

// Make every Chrome window blink in the Windows taskbar.
async function flashChrome() {
  const wins = await chrome.windows.getAll().catch(() => []);
  for (const w of wins) if (!w.focused) chrome.windows.update(w.id, { drawAttention: true }).catch(() => {});
}

async function clearSlotNotifications(slot) {
  const all = await chrome.notifications.getAll();
  for (const id of Object.keys(all)) if (id.startsWith(`remind-${slot}-`)) chrome.notifications.clear(id);
}

/* ---------- Alarm sound (played in an offscreen page) ---------- */

let creatingOffscreen = null;
async function ensureOffscreen() {
  const has = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] }).then((c) => c.length > 0).catch(() => false);
  if (has) return;
  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen
      .createDocument({ url: "offscreen.html", reasons: ["AUDIO_PLAYBACK"], justification: "Plays the report reminder alarm." })
      .catch(() => {})
      .finally(() => (creatingOffscreen = null));
  }
  await creatingOffscreen;
}

// Chrome closes the hidden sound page after ~30 s of silence, so by the 2nd and 3rd warning (10 min later)
// it is usually gone. Make sure it exists, and if the message still finds nobody, open it again and retry once.
// Rings for 5 seconds (or until stopSound() – the employee cancelled it). Shorter for a preview.
async function playSound(seconds = 5) {
  const msg = { target: "offscreen", type: "PLAY", seconds };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await ensureOffscreen();
      await chrome.runtime.sendMessage(msg);
      return;
    } catch {
      await chrome.offscreen.closeDocument().catch(() => {}); // half-closed page: start fresh
      await sleep(300);
    }
  }
}

function stopSound() {
  chrome.runtime.sendMessage({ target: "offscreen", type: "STOP" }).catch(() => {});
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "refresh-schedule") return scheduleReminders();
  if (alarm.name.startsWith("snooze-")) return remindAgain(alarm.name.slice(7));
  if (alarm.name.startsWith("warn-")) return warn(alarm.name.slice(5));
  if (alarm.name.startsWith("send-")) return sendScheduled(alarm.name.slice(5));
  if (alarm.name === "flush-results") return flushResults();
  if (alarm.name.startsWith("slot-")) {
    const slot = alarm.name.slice(5);
    const cfg = await getConfig();
    const schedule = await getSchedule(cfg);
    const rem = await getState(today(schedule.timezone).day);
    // No reset here: the count is per day, so a second report-time alarm on the same day can never restart the 3 reminders.
    await warn(slot);
    await scheduleReminders(); // plan tomorrow's one
  }
});

// After a snooze, show the current warning again, without sound (it does not count as a new warning).
async function remindAgain(slot) {
  const cfg = await getConfig();
  const schedule = await getSchedule(cfg);
  const rem = await getState(today(schedule.timezone).day);
  if (rem.done[slot] || !isOpenNow(schedule, slot) || (await slotOnServer(cfg, slot))) return;
  await remind(slot, rem.warned[slot] || 1, cfg.warnCount, cfg, true);
}

function slotFromNotification(id) {
  return (id.match(/^remind-(START|MID|END)-/) || [])[1];
}

chrome.notifications.onClicked.addListener(async (id) => {
  if (id === "update-extension") {
    chrome.notifications.clear(id);
    const cfg = await getConfig();
    chrome.tabs.create({ url: `${cfg.appUrl}/setup` });
    return;
  }
  if (id.startsWith("sched-")) {
    chrome.notifications.clear(id);
    stopSound();
    return;
  }
  const slot = slotFromNotification(id);
  if (!slot) return;
  stopSound();
  chrome.notifications.clear(id);
  const cfg = await getConfig();
  const schedule = await getSchedule(cfg);
  const rem = await getState(today(schedule.timezone).day);
  await openReportWindow(slot, rem.warned[slot] || 1, cfg.warnCount, cfg);
});

chrome.notifications.onButtonClicked.addListener(async (id, button) => {
  const slot = slotFromNotification(id);
  if (!slot) return;
  stopSound();
  chrome.notifications.clear(id);
  const cfg = await getConfig();
  if (button === 0) {
    const schedule = await getSchedule(cfg);
    const rem = await getState(today(schedule.timezone).day);
    await openReportWindow(slot, rem.warned[slot] || 1, cfg.warnCount, cfg);
  } else {
    await chrome.alarms.create(`snooze-${slot}`, { when: Date.now() + Math.min(5, cfg.warnGapMin) * 60000 });
  }
});

// Closing a reminder notification (its ✕) also cancels the alarm.
chrome.notifications.onClosed.addListener((id, byUser) => {
  if (byUser && id.startsWith("remind-")) stopSound();
});

chrome.windows.onRemoved.addListener(async (winId) => {
  const { popupWinId } = await chrome.storage.session.get("popupWinId");
  if (popupWinId === winId) chrome.storage.session.remove("popupWinId");
});

chrome.runtime.onInstalled.addListener((details) => {
  scheduleReminders();
  if (details.reason === "install") chrome.runtime.openOptionsPage();
});
chrome.runtime.onStartup.addListener(scheduleReminders);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && (changes.appUrl || changes.workDays)) scheduleReminders();
});

function isExtensionPage(sender) {
  return (sender.url || "").startsWith(chrome.runtime.getURL(""));
}

// Used by the options page and toolbar popup.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !isExtensionPage(sender) || msg?.target === "offscreen") return false;
  if (msg?.type === "TEST_REMINDER") {
    getConfig().then((cfg) => remind(msg.slot || "START", msg.n || 1, cfg.warnCount, cfg, false, true));
  }
  if (msg?.type === "PREVIEW_SOUND") playSound(5);
  if (msg?.type === "STOP_SOUND") stopSound();
  if (msg?.type === "RESCHEDULE") scheduleReminders();
  if (msg?.type === "WA_STATUS_FOR_POPUP") {
    waStatus().then(sendResponse);
    return true;
  }
  if (msg?.type === "TODAY_FOR_POPUP") {
    (async () => {
      const cfg = await getConfig();
      const schedule = await getSchedule(cfg);
      const t = today(schedule.timezone);
      const rem = await getState(t.day);
      return {
        schedule,
        workDay: cfg.workDays.includes(t.weekday),
        warnCount: cfg.warnCount,
        slots: SLOT_ORDER.map((s) => ({
          slot: s,
          name: SLOTS[s].name,
          time: schedule[SLOTS[s].key],
          at: t.at(schedule[SLOTS[s].key]),
          openAt: t.at(windowOpen(schedule, s)),
          closeAt: t.at(windowClose(schedule, s)),
          window: [windowOpen(schedule, s), windowClose(schedule, s)],
          done: !!rem.done[s],
          warned: rem.warned[s] || 0,
        })),
      };
    })().then(sendResponse);
    return true;
  }
  return false;
});
