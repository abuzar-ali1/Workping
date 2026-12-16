// Auto mid-day / end-of-day reports from the morning tasks: the employee's switch and times, today's tasks, and ticking.
import { z } from "zod";
import { db, getSettings, tidyReports } from "@/lib/db";
import { fail, json, requireUser } from "@/lib/api";
import { nowInZone } from "@/lib/time";
import { addExtraTask, autoTime, defaultDone, parseDone, parseTasks, removeExtraTask, rescheduleToday, saveTicks, timeProblem } from "@/lib/tasks";

export async function GET() {
  const { user, res } = await requireUser();
  if (res) return res;
  const s = await getSettings();
  await tidyReports(s);
  const { day } = nowInZone(s.timezone);
  const plan = await db.taskPlan.findUnique({ where: { userId_day: { userId: user.id, day } } });
  let today = null;
  if (plan) {
    const tasks = parseTasks(plan.tasks);
    const reports = await db.report.findMany({ where: { id: { in: [plan.midReportId, plan.endReportId].filter(Boolean) } } });
    const slot = (key: "MID" | "END") => {
      const r = reports.find((x) => x.id === (key === "MID" ? plan.midReportId : plan.endReportId));
      const ticked = parseDone(key === "MID" ? plan.midDone : plan.endDone);
      return {
        id: r?.id ?? "",
        status: r?.status ?? "NONE", // SCHEDULED | SENT | FAILED | NONE (not made: already sent by hand, or its time passed)
        at: r?.scheduledFor ?? null,
        sentAt: r?.sentAt ?? null,
        ticked: ticked !== null,
        done: ticked ?? defaultDone(key, tasks.length),
        message: r?.polishedText ?? "",
      };
    };
    today = { tasks: tasks.map((t) => ({ label: t.label, extra: !!t.extra })), mid: slot("MID"), end: slot("END") };
  }
  return json({
    allowed: user.autoTasksAllowed,
    on: user.autoTasks && user.autoTasksAllowed,
    midAt: autoTime(user, s, "MID"),
    endAt: autoTime(user, s, "END"),
    today,
  });
}

const Patch = z.object({
  on: z.boolean().optional(),
  midAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a valid time.").optional(),
  endAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a valid time.").optional(),
});

// Turn auto reports on/off and pick their times.
export async function PATCH(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.");
  const s = await getSettings();
  const { on, midAt, endAt } = parsed.data;
  if (!user.autoTasksAllowed) return fail("Auto reports are not turned on for you. Ask your admin.", 403);
  const problem = (midAt && timeProblem(s, "MID", midAt)) || (endAt && timeProblem(s, "END", endAt));
  if (problem) return fail(problem);
  const updated = await db.user.update({
    where: { id: user.id },
    data: { ...(on !== undefined ? { autoTasks: on } : {}), ...(midAt ? { autoMidAt: midAt } : {}), ...(endAt ? { autoEndAt: endAt } : {}) },
  });
  await rescheduleToday(updated);
  return json({ ok: true });
}

const Tick = z.object({ slot: z.enum(["MID", "END"]), done: z.array(z.number().int().min(0)).max(50) });

// The employee ticked which tasks are done: the waiting report is rewritten.
export async function POST(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const parsed = Tick.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request.");
  const s = await getSettings();
  const { day } = nowInZone(s.timezone);
  const id = await saveTicks(user, day, parsed.data.slot, parsed.data.done);
  if (id === null) return fail("There are no tasks for today yet. Send your morning report first.", 404);
  return json({ ok: true });
}

const Extra = z.union([
  z.object({ add: z.string().trim().min(1, "Write the task first.").max(1000) }),
  z.object({ remove: z.number().int().min(0) }),
]);

// Add a task given during the day (the AI clarifies it), or remove one of those extra tasks.
export async function PUT(req: Request) {
  const { user, res } = await requireUser();
  if (res) return res;
  const parsed = Extra.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.");
  const s = await getSettings();
  const { day } = nowInZone(s.timezone);
  const problem = "add" in parsed.data ? await addExtraTask(user, day, parsed.data.add) : await removeExtraTask(user, day, parsed.data.remove);
  if (problem) return fail(problem);
  return json({ ok: true });
}
