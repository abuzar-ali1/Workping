import Anthropic from "@anthropic-ai/sdk";
import { SLOT_LABEL, type Slot } from "./time";

// Which AI to use:
//   AI_PROVIDER="gemini"  -> Google Gemini (has a FREE tier)  needs GEMINI_API_KEY
//   AI_PROVIDER="claude"  -> Anthropic Claude (paid)           needs ANTHROPIC_API_KEY
// If AI_PROVIDER is empty, Gemini is used when GEMINI_API_KEY is set, otherwise Claude.

const SYSTEM = `You polish employee work reports before they are posted to a company WhatsApp group.

Rules:
- Fix spelling, grammar and punctuation. Make the wording clear and professional.
- Do NOT shorten the report. Keep every task and every detail the employee wrote (names of clients, pages, tools, people, numbers, problems, next steps).
- Expand each point a little into a complete, informative sentence: add short helpful wording that explains what was done and why, based only on what the employee wrote. The polished report should be about as long as the original or a bit longer, never noticeably shorter.
- Never invent tasks, numbers, names, times or results that are not in the original. Do not add outcomes or opinions the employee did not state (e.g. do not say a meeting was "productive" or something was "finalized" unless they said so).
- If the text is in Roman Urdu, Urdu, or mixed Urdu/English, translate it into clear English.
- Format as a bullet list using "• " at the start of each line, one task per line. If the original is a single short sentence, one or two bullets are fine.
- Do not use any emojis or symbols other than the "• " bullets. No greeting, no sign-off, no headings, no explanations, no markdown other than the bullets.
- Output only the polished report text.`;

export class PolishError extends Error {}

function provider(): "gemini" | "claude" {
  const p = (process.env.AI_PROVIDER || "").toLowerCase();
  if (p === "gemini" || p === "claude") return p;
  return process.env.GEMINI_API_KEY ? "gemini" : "claude";
}

export async function polishReport(text: string, slot: Slot): Promise<string> {
  const userText = `Report type: ${SLOT_LABEL[slot]}\n\nOriginal report:\n<report>\n${text}\n</report>`;
  const clean = (await askAI(SYSTEM, userText)).trim();
  if (!clean) throw new PolishError("The AI returned an empty result. Please try again.");
  return clean;
}

/** One question to whichever AI is set up (Gemini or Claude). */
export function askAI(system: string, userText: string): Promise<string> {
  return provider() === "gemini" ? polishWithGemini(userText, system) : polishWithClaude(userText, system);
}

/* ---------------- Google Gemini (free tier) ---------------- */

async function polishWithGemini(userText: string, system = SYSTEM): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new PolishError("The free AI key is not set yet. Add GEMINI_API_KEY to the .env file and restart the app.");
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: userText }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 2048 },
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new PolishError("Could not reach the AI service. Check the internet connection.");
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg: string = data?.error?.message || `HTTP ${res.status}`;
    if (res.status === 429) throw new PolishError("The free AI limit is reached for now. Please try again in a minute (or send the text as written).");
    if (res.status === 400 && /api key/i.test(msg)) throw new PolishError("The Gemini API key is wrong. Ask your admin to check GEMINI_API_KEY.");
    if (res.status === 401 || res.status === 403) throw new PolishError("The Gemini API key is not allowed. Ask your admin to check GEMINI_API_KEY.");
    if (res.status === 404) throw new PolishError(`The AI model "${model}" was not found. Ask your admin to check GEMINI_MODEL.`);
    throw new PolishError(`AI error: ${msg}`);
  }

  const candidate = data?.candidates?.[0];
  if (!candidate || candidate.finishReason === "SAFETY" || data?.promptFeedback?.blockReason) {
    throw new PolishError("The AI could not polish this text. You can send it as written.");
  }
  return (candidate.content?.parts ?? []).map((p: { text?: string; thought?: boolean }) => (p.thought ? "" : p.text ?? "")).join("");
}

/* ---------------- Anthropic Claude (paid) ---------------- */

let claude: Anthropic | null = null;

async function polishWithClaude(userText: string, system = SYSTEM): Promise<string> {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new PolishError("No AI key is set yet. Add GEMINI_API_KEY (free) or ANTHROPIC_API_KEY to the .env file and restart the app.");
  }
  claude ??= new Anthropic();
  let response;
  try {
    response = await claude.beta.messages.create({
      model: process.env.CLAUDE_MODEL || "claude-opus-5-5",
      max_tokens: 2000,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system,
      messages: [{ role: "user", content: userText }],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new PolishError("The AI API key is missing or wrong. Ask your admin to check ANTHROPIC_API_KEY.");
    if (err instanceof Anthropic.RateLimitError) throw new PolishError("The AI is busy right now. Please try again in a minute.");
    if (err instanceof Anthropic.APIConnectionError) throw new PolishError("Could not reach the AI service. Check the internet connection.");
    if (err instanceof Anthropic.APIError) throw new PolishError(`AI error: ${err.message}`);
    throw err;
  }
  if (response.stop_reason === "refusal") {
    throw new PolishError("The AI could not polish this text. You can send it as written.");
  }
  return response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
}
