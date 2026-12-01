import { safeUser } from "@/lib/auth";
import { json, requireUser } from "@/lib/api";

export async function GET() {
  const { user, res } = await requireUser();
  if (res) return res;
  return json({ user: safeUser(user) });
}
