// Public: the Chrome extension reads report times from here to show reminders.
import { getSettings } from "@/lib/db";
import { json } from "@/lib/api";
import { LATEST_EXTENSION } from "@/lib/version";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSettings();
  return json({
    companyName: s.companyName,
    timezone: s.timezone,
    startTime: s.startTime,
    midTime: s.midTime,
    endTime: s.endTime,
    midOpen: s.midOpen,
    endOpen: s.endOpen,
    dayClose: s.dayClose,
    // Extensions older than this tell the employee to update (v1.5.0 and later).
    latestExtension: LATEST_EXTENSION,
  });
}
