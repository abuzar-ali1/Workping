import { NextResponse } from "next/server";
import { currentUser } from "./auth";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function requireUser() {
  const user = await currentUser();
  if (!user) return { user: null, res: fail("Please log in.", 401) } as const;
  return { user, res: null } as const;
}

export async function requireAdmin() {
  const user = await currentUser();
  if (!user) return { user: null, res: fail("Please log in.", 401) } as const;
  if (user.role !== "ADMIN") return { user: null, res: fail("Admins only.", 403) } as const;
  return { user, res: null } as const;
}
