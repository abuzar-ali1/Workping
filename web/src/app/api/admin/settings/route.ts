import { z } from "zod";
import { db, getSettings } from "@/lib/db";
import { fail, json, requireAdmin } from "@/lib/api";
import { scheduleProblem } from "@/lib/time";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM time format.");

const Update = z.object({
  companyName: z.string().trim().min(1),
  timezone: z.string().trim().min(1),
  startTime: hhmm,
  midTime: hhmm,
  endTime: hhmm,
  midOpen: hhmm,
  endOpen: hhmm,
  dayClose: hhmm,
  groupName: z.string().trim().min(1, "Enter the team WhatsApp group name.").max(100),
  autoSend: z.boolean(),
});

export async function GET() {
  const { res } = await requireAdmin();
  if (res) return res;
  return json({ settings: await getSettings() });
}

export async function PUT(req: Request) {
  const { res } = await requireAdmin();
  if (res) return res;
  const parsed = Update.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.");
  const problem = scheduleProblem(parsed.data);
  if (problem) return fail(problem);
  try {
    new Intl.DateTimeFormat("en", { timeZone: parsed.data.timezone });
  } catch {
    return fail("Unknown time zone. Example: Asia/Karachi");
  }
  const settings = await db.settings.upsert({
    where: { id: 1 },
    update: parsed.data,
    create: { id: 1, ...parsed.data },
  });
  return json({ settings });
}
