"use client";
// fetch() that never throws: if the WorkPing server can't be reached,
// it returns a normal error response so screens can show a friendly message.

export const SERVER_DOWN_MESSAGE =
  "Can't reach the WorkPing server. Make sure it is running (double-click \"Start WorkPing\"), then try again.";

export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    return new Response(JSON.stringify({ error: SERVER_DOWN_MESSAGE }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
}
