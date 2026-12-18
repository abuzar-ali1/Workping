// Auto mid-day / end-of-day reports made from the morning tasks.
//
// When an employee has "Auto reports from my morning tasks" on and sends the morning report, WorkPing:
//  1) asks the AI to turn the morning report into a short list of clear tasks,
//  2) schedules the mid-day report (first 2 tasks done, the rest in progress) and the end-of-day report (all done)
//     at the employee's chosen times. The Chrome extension sends them like any scheduled report.
// Before each one goes out the employee can tick what is really done; whatever they tick replaces the default.
import type { User } from "@prisma/client";
import { db, getSettings } from "./db";
import { askAI } from "./polish";
import { buildWhatsAppMessage, nowInZone, slotWindows, toMinutes, zonedTime, type ScheduleTimes } from "./time";

export type Task = { label: string; done: string; doing: string; extra?: boolean };
export const MAX_TASKS = 30;
export type AutoSlot = "MID" | "END";

const SYSTEM = `You turn an employee's morning work plan into a list of their tasks for today.

Return ONLY a JSON array, no other text. One object per task, in the same order as the plan:
[{"label": "...", "done": "...", "doing": "..."}]

- "label": the task as a short clear title (3–10 words), e.g. "Homepage banner design for ABC Traders".
- "done": ONE short line (about 8–15 words) that starts with a past-tense action verb, e.g. "Designed the homepage banner for ABC Traders with layout, colours and text." or "Prepared the invoice for Ali Traders and checked the amounts."
- "doing": ONE short line (about 8–15 words) that starts with an -ing action verb, e.g. "Designing the homepage banner for ABC Traders, working on layout and colours." or "Developing the login page for the client website."

Add just a small touch of detail (a few words on what the work involves, e.g. for an invoice: amounts and details; for social media posts: creatives and captions; for SEO: page issues) so the task doesn't look like a quick, easy job. Keep it short: one line, never a long sentence or a paragraph. Write it professionally, like a good employee reporting to a manager.
Do not use the words "completed", "complete", "in progress" or "in process"; the verb itself shows whether it is done (e.g. Designed, Prepared, Fixed, Sent) or still going on (e.g. Working on, Designing, Developing, Preparing).
Never invent client names, people, numbers, amounts, dates or results that the employee did not write (do not say something was "approved", "shared for review" or "sent to the client" unless they wrote it). If the plan is in Roman Urdu or Urdu, write in clear English.
Keep every task, however many there are (it can be 1 or 20); do not merge different tasks and do not drop any. No emojis.`;

/** The tasks in the morning report. Uses the AI; if that fails, each bullet/line becomes a task as written. */
export async function extractTasks(text: string): Promise<Task[]> {
  try {
    const out = await Promise.race([
      askAI(SYSTEM, `Morning plan:\n<plan>\n${text}\n</plan>`),
      new Promise<string>((_, no) => setTimeout(() => no(new Error("slow")), 45_000)),
    ]);
    const json = out.slice(out.indexOf("["), out.lastIndexOf("]") + 1);
    const list = (JSON.parse(json) as Partial<Task>[])
      .map((t) => ({ label: clean(t.label), done: clean(t.done), doing: clean(t.doing) }))
      .filter((t) => t.label)
      .map((t) => ({ label: t.label, done: t.done || t.label, doing: t.doing || t.label }))
      .slice(0, MAX_TASKS);
    if (list.length) return list;
  } catch {
    // fall back to the lines below
  }
  return text
    .split(/\n+/)
    .map((l) => clean(l.replace(/^\s*(?:[•\-*·]|\d+[.)])\s*/, "")))
    .filter(Boolean)
    .slice(0, MAX_TASKS)
    .map((l) => ({ label: l, done: l, doing: l }));
}

function clean(v: unknown) {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
}

/** If the employee doesn't tick anything: mid-day = every task in progress, end of day = every task done. */
export function defaultDone(slot: AutoSlot, n: number): number[] {
  return slot === "END" ? Array.from({ length: n }, (_, i) => i) : [];
}

/** Auto reports are on only if the admin allowed them AND the employee's own switch is on. */
export const autoOn = (u: Pick<User, "autoTasks" | "autoTasksAllowed">) => u.autoTasks && u.autoTasksAllowed;

/** The report text: done tasks on top (past tense), the ones still going on below (-ing). No headings —
 *  the wording itself shows which is which. */
export function reportBody(tasks: Task[], done: number[]) {
  const yes = tasks.filter((_, i) => done.includes(i)).map((t) => `• ${t.done}`);
  const no = tasks.filter((_, i) => !done.includes(i)).map((t) => `• ${t.doing}`);
  return [yes.join("\n"), no.join("\n")].filter(Boolean).join("\n\n");
}

export function parseTasks(json: string): Task[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** The ticked task numbers, or null if the employee hasn't ticked yet. */
export function parseDone(json: string): number[] | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : null;
  } catch {
    return null;
  }
}

/** The employee's send time for this slot (their own, or the company time). */
export function autoTime(user: Pick<User, "autoMidAt" | "autoEndAt">, s: ScheduleTimes & { midTime: string; endTime: string }, slot: AutoSlot) {
  return (slot === "MID" ? user.autoMidAt || s.midTime : user.autoEndAt || s.endTime) as string;
}

/** Problem with a chosen time, or null. Mid-day/end-of-day times must be inside that report's time window. */
export function timeProblem(s: ScheduleTimes, slot: AutoSlot, hhmm: string) {
  const w = slotWindows(s)[slot];
  const m = toMinutes(hhmm);
  return m >= w.open && m < w.close ? null : `The ${slot === "MID" ? "mid-day" : "end-of-day"} time must be between ${w.openAt} and ${w.closeAt}.`;
}

/** When the report should go out today: the chosen time, or in 5 minutes if that time already passed (null if its window closed). */
function sendMoment(s: ScheduleTimes, day: string, hhmm: string, slot: AutoSlot) {
  const { minutes } = nowInZone(s.timezone);
  const w = slotWindows(s)[slot];
  let at = toMinutes(hhmm);
  if (at <= minutes) at = minutes + 5;
  if (at < w.open) at = w.open;
  if (at >= w.close) return null;
  const hh = `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;
  return zonedTime(day, hh, s.timezone);
}

/** Write (or rewrite) one auto report. Keeps the same report id while it is still scheduled, so the extension finds it. */
async function writeReport(user: User, plan: { tasks: Task[]; done: number[] | null; reportId: string }, slot: AutoSlot, day: string) {
  const s = await getSettings();
  const done = plan.done ?? defaultDone(slot, plan.tasks.length);
  const body = reportBody(plan.tasks, done);
  const data = {
    rawText: `(Made from this morning's tasks${plan.done ? ", ticked by the employee" : ", not ticked: default"})`,
    polishedText: body,
    finalMessage: buildWhatsAppMessage({ slot, day, body }),
    groupName: s.groupName,
  };
  const old = plan.reportId ? await db.report.findUnique({ where: { id: plan.reportId } }) : null;
  if (old && old.status === "SCHEDULED") {
    await db.report.update({ where: { id: old.id }, data });
    return old.id;
  }
  if (old) return old.id; // already sent (or failed): leave it alone
  // A report for this slot that is already sent or scheduled by the employee: don't add another one.
  if (await db.report.findFirst({ where: { userId: user.id, day, slot, status: { in: ["SENT", "SCHEDULED"] } } })) return "";
  const at = sendMoment(s, day, autoTime(user, s, slot), slot);
  if (!at || !s.groupName) return "";
  const r = await db.report.create({ data: { userId: user.id, slot, day, status: "SCHEDULED", scheduledFor: at, ...data } });
  return r.id;
}

/** Morning report sent: make today's task list and schedule the mid-day and end-of-day reports. */
export async function planFromMorning(user: User, morningText: string, day: string) {
  if (!autoOn(user)) return;
  const tasks = await extractTasks(morningText);
  if (!tasks.length) return;
  const old = await db.taskPlan.findUnique({ where: { userId_day: { userId: user.id, day } } });
  // A new morning report replaces the old plan and its waiting auto reports.
  if (old) {
    const ids = [old.midReportId, old.endReportId].filter(Boolean);
    await db.report.deleteMany({ where: { id: { in: ids }, status: "SCHEDULED" } });
    await db.taskPlan.delete({ where: { id: old.id } });
  }
  const plan = await db.taskPlan.create({ data: { userId: user.id, day, tasks: JSON.stringify(tasks) } });
  const midReportId = await writeReport(user, { tasks, done: null, reportId: "" }, "MID", day);
  const endReportId = await writeReport(user, { tasks, done: null, reportId: "" }, "END", day);
  await db.taskPlan.update({ where: { id: plan.id }, data: { midReportId, endReportId } });
}

/** The employee ticked what's done: rewrite that waiting report. */
export async function saveTicks(user: User, day: string, slot: AutoSlot, done: number[]) {
  const plan = await db.taskPlan.findUnique({ where: { userId_day: { userId: user.id, day } } });
  if (!plan) return null;
  const tasks = parseTasks(plan.tasks);
  const clean = [...new Set(done)].filter((i) => i >= 0 && i < tasks.length).sort((a, b) => a - b);
  const key = slot === "MID" ? "midReportId" : "endReportId";
  const reportId = await writeReport(user, { tasks, done: clean, reportId: plan[key] }, slot, day);
  await db.taskPlan.update({ where: { id: plan.id }, data: { [slot === "MID" ? "midDone" : "endDone"]: JSON.stringify(clean), [key]: reportId } });
  return reportId;
}

/** Times changed or the switch was turned off: move or remove today's waiting auto reports. */
export async function rescheduleToday(user: User) {
  const s = await getSettings();
  const { day } = nowInZone(s.timezone);
  const plan = await db.taskPlan.findUnique({ where: { userId_day: { userId: user.id, day } } });
  if (!plan) {
    // Switched on after today's morning report went out: make today's task list from that report now.
    if (!autoOn(user)) return;
    const morning = await db.report.findFirst({ where: { userId: user.id, day, slot: "START", status: "SENT" }, orderBy: { sentAt: "desc" } });
    if (morning) await planFromMorning(user, morning.polishedText || morning.finalMessage, day);
    return;
  }
  for (const slot of ["MID", "END"] as const) {
    const key = slot === "MID" ? "midReportId" : "endReportId";
    const id = plan[key];
    if (!autoOn(user)) {
      if (id) await db.report.deleteMany({ where: { id, status: "SCHEDULED" } });
      continue;
    }
    const at = sendMoment(s, day, autoTime(user, s, slot), slot);
    const report = id ? await db.report.findUnique({ where: { id } }) : null;
    if (report) {
      if (at && report.status === "SCHEDULED") await db.report.update({ where: { id }, data: { scheduledFor: at } });
      continue;
    }
    // Turned back on (its report was removed): make it again.
    const done = parseDone(slot === "MID" ? plan.midDone : plan.endDone);
    const newId = await writeReport(user, { tasks: parseTasks(plan.tasks), done, reportId: "" }, slot, day);
    await db.taskPlan.update({ where: { id: plan.id }, data: { [key]: newId } });
  }
}

/** Rewrite both waiting auto reports from the plan as it is now. */
async function rewriteBoth(user: User, day: string, planId: string) {
  const plan = await db.taskPlan.findUniqueOrThrow({ where: { id: planId } });
  const tasks = parseTasks(plan.tasks);
  const midReportId = await writeReport(user, { tasks, done: parseDone(plan.midDone), reportId: plan.midReportId }, "MID", day);
  const endReportId = await writeReport(user, { tasks, done: parseDone(plan.endDone), reportId: plan.endReportId }, "END", day);
  await db.taskPlan.update({ where: { id: planId }, data: { midReportId, endReportId } });
}

/** A new task given during the day (by the boss / a head): the AI clarifies it and it is added to today's list.
 *  Mid-day: it shows as in progress (unless ticked). End of day: it goes as done, like every other task. */
export async function addExtraTask(user: User, day: string, text: string) {
  const plan = await db.taskPlan.findUnique({ where: { userId_day: { userId: user.id, day } } });
  if (!plan) return "There are no tasks for today yet. Send your morning report first.";
  const tasks = parseTasks(plan.tasks);
  if (tasks.length >= MAX_TASKS) return `You can have up to ${MAX_TASKS} tasks in a day.`;
  const added = (await extractTasks(text)).slice(0, MAX_TASKS - tasks.length).map((t) => ({ ...t, extra: true }));
  if (!added.length) return "Write the task first.";
  const all = [...tasks, ...added];
  const newIdx = added.map((_, i) => tasks.length + i);
  const endDone = parseDone(plan.endDone);
  await db.taskPlan.update({
    where: { id: plan.id },
    data: { tasks: JSON.stringify(all), ...(endDone ? { endDone: JSON.stringify([...endDone, ...newIdx]) } : {}) },
  });
  await rewriteBoth(user, day, plan.id);
  return null;
}

/** Remove a task from today's list (a morning task the employee won't do today, or an extra one).
 *  It leaves both reports; at least one task has to stay. */
export async function removeTask(user: User, day: string, index: number) {
  const plan = await db.taskPlan.findUnique({ where: { userId_day: { userId: user.id, day } } });
  if (!plan) return "There are no tasks for today.";
  const tasks = parseTasks(plan.tasks);
  if (!tasks[index]) return "That task is not in today's list any more.";
  if (tasks.length === 1) return "Keep at least one task. To stop the auto reports today, switch Auto reports off.";
  const shift = (json: string) => {
    const d = parseDone(json);
    return d ? JSON.stringify(d.filter((i) => i !== index).map((i) => (i > index ? i - 1 : i))) : "";
  };
  await db.taskPlan.update({
    where: { id: plan.id },
    data: { tasks: JSON.stringify(tasks.filter((_, i) => i !== index)), midDone: shift(plan.midDone), endDone: shift(plan.endDone) },
  });
  await rewriteBoth(user, day, plan.id);
  return null;
}
