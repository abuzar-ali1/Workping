// Sends phone/laptop reminder notifications at report times: up to 3 warnings per report, 10 minutes apart,
// stopping as soon as the report is sent (or scheduled) or its window closes. Sundays are off.
//
// Something must call this every 5 minutes (e.g. cron-job.org):  GET /api/cron/remind?key=<CRON_SECRET>
// Add &dry=1 to see who would get a reminder without sending anything.
import { db, getSettings } from "@/lib/db";
import { fail, json } from "@/lib/api";
import { nowInZone, REMIND_KEY, SLOT_ORDER, slotWindows, toMinutes, type Slot } from "@/lib/time";
import { pushConfigured, sendToUser } from "@/lib/webpush";

export const dynamic = "force-dynamic";

const WARN_COUNT = 3;
const WARN_GAP_MIN = 10;
const LABEL: Record<Slot, string> = { START: "morning", MID: "mid-day", END: "end-of-day" };
const PROMPT: Record<Slot, string> = {
  START: "What will you work on today?",
  MID: "What have you done so far today?",
  END: "What did you complete today?",
};

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const url = new URL(req.url);
  return url.searchParams.get("key") === secret || req.headers.get("authorization") === `Bearer ${secret}`;
}

function message(slot: Slot, n: number) {
  const label = LABEL[slot];
  if (n >= WARN_COUNT) return { title: `🚨 Last reminder – ${label} report`, body: `Your ${label} report is still not sent. Tap to write it now.` };
  if (n > 1) return { title: `⚠️ Reminder ${n} of ${WARN_COUNT} – ${label} report`, body: `Your ${label} report is not sent yet. Tap to write it.` };
  return { title: `🔔 Time for your ${label} report`, body: `${PROMPT[slot]} Tap to write it.` };
}

export async function GET(req: Request) {
  if (!authorized(req)) return fail("Not allowed.", 401);
  if (!pushConfigured()) return fail("Reminders are not set up: add the VAPID keys and/or FIREBASE_SERVICE_ACCOUNT.", 503);
  const dry = new URL(req.url).searchParams.get("dry") === "1";

  const s = await getSettings();
  const { day, minutes } = nowInZone(s.timezone);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: s.timezone, weekday: "short" }).format(new Date());
  if (weekday === "Sun") return json({ day, sent: [], note: "Sunday – no reminders." });

  const windows = slotWindows(s);
  const result: { user: string; slot: Slot; warning: number; devices: number }[] = [];

  for (const slot of SLOT_ORDER) {
    const from = toMinutes(s[REMIND_KEY[slot]]);
    if (minutes < from || minutes >= windows[slot].close) continue;
    const due = Math.min(WARN_COUNT, 1 + Math.floor((minutes - from) / WARN_GAP_MIN));

    // Employees with reminders on, at least one device, and no sent/scheduled report for this slot today.
    const users = await db.user.findMany({
      where: {
        active: true,
        remindersOn: true,
        pushSubs: { some: {} },
        reports: { none: { day, slot, status: { in: ["SENT", "SCHEDULED"] } } },
      },
      select: { id: true, name: true },
    });

    for (const u of users) {
      const last = await db.pushLog.findFirst({ where: { userId: u.id, day, slot }, orderBy: { n: "desc" } });
      if (last && last.n >= due) continue; // this warning already went out
      if (dry) {
        result.push({ user: u.name, slot, warning: due, devices: -1 });
        continue;
      }
      // Claim the warning first, so two cron calls at the same time can't both send it.
      try {
        await db.pushLog.create({ data: { userId: u.id, day, slot, n: due } });
      } catch {
        continue;
      }
      const devices = await sendToUser(u.id, {
        ...message(slot, due),
        url: `/?slot=${slot}&warn=${due}&of=${WARN_COUNT}`,
        tag: `workping-${slot}`,
        final: due >= WARN_COUNT,
      });
      result.push({ user: u.name, slot, warning: due, devices });
    }
  }

  // Auto reports from the morning tasks: 15 minutes before one goes out, ask the employee to tick what's done.
  const plans = await db.taskPlan.findMany({ where: { day } });
  for (const p of plans) {
    for (const slot of ["MID", "END"] as const) {
      const id = slot === "MID" ? p.midReportId : p.endReportId;
      if (!id || (slot === "MID" ? p.midDone : p.endDone)) continue; // nothing waiting, or already ticked
      const r = await db.report.findUnique({ where: { id } });
      if (!r || r.status !== "SCHEDULED" || !r.scheduledFor) continue;
      const left = (r.scheduledFor.getTime() - Date.now()) / 60000;
      if (left < 0 || left > 15) continue;
      const u = await db.user.findUnique({ where: { id: p.userId }, select: { id: true, name: true, active: true } });
      if (!u?.active) continue;
      const key = `TASKS-${slot}`;
      if (await db.pushLog.findFirst({ where: { userId: u.id, day, slot: key } })) continue;
      if (dry) {
        result.push({ user: u.name, slot, warning: 0, devices: -1 });
        continue;
      }
      try {
        await db.pushLog.create({ data: { userId: u.id, day, slot: key, n: 1 } });
      } catch {
        continue;
      }
      const label = slot === "MID" ? "mid-day" : "end-of-day";
      const devices = await sendToUser(u.id, {
        title: `📝 Tick your done tasks – ${label} report`,
        body: `Your ${label} report goes out in ${Math.max(1, Math.round(left))} min. Tap to tick what's done${slot === "MID" ? " (otherwise the first 2 tasks go as done)" : " (otherwise all tasks go as done)"}.`,
        url: "/#tasks",
        tag: `workping-tasks-${slot}`,
      });
      result.push({ user: u.name, slot, warning: 0, devices });
    }
  }

  // Keep the log small: forget days older than a week.
  if (!dry) await db.pushLog.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 7 * 864e5) } } });

  return json({ day, time: `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`, dry, sent: result });
}
