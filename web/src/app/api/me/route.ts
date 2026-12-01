import { safeUser } from "@/lib/auth";
import { json, requireUser } from "@/lib/api";
import { getSettings } from "@/lib/db";

export async function GET() {
  const { user, res } = await requireUser();
  if (res) return res;
  // The group shown and used is always the one team group set by the admin.
  const s = await getSettings();
  return json({ user: { ...safeUser(user), groupName: s.groupName } });
}
