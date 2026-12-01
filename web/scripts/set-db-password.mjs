// Puts your Supabase database password into BOTH ONLINE_ lines of .env, correctly encoded
// (so symbols like @ # / are fine), then checks that Supabase accepts it.
// Run with:  npm run set-db-password
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = join(root, ".env");
const KEYS = ["ONLINE_DATABASE_URL", "ONLINE_DIRECT_URL"];

// Read a line from the keyboard without showing it on screen.
function askHidden(question) {
  return new Promise((resolve) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          return resolve(value);
        }
        if (ch === "\u0003") process.exit(1); // Ctrl+C
        if (ch === "\u0008" || ch === "\u007f") { if (value) { value = value.slice(0, -1); process.stdout.write("\b \b"); } continue; }
        value += ch;
        process.stdout.write("*");
      }
    };
    stdin.on("data", onData);
  });
}

let text = readFileSync(envPath, "utf8");
const lineRe = (k) => new RegExp("^" + k + '="(.*)"\\s*$', "m");
for (const k of KEYS) if (!lineRe(k).test(text) || !text.match(lineRe(k))[1]) {
  console.error(`\n❌ ${k} is empty in .env. Paste the address from Supabase → Connect → ORMs → Prisma first.\n`);
  process.exit(1);
}

console.log("\nType (or paste with right-click) your Supabase DATABASE password, then press Enter.");
console.log("It is hidden while you type. Tip: in PowerShell, right-click pastes.\n");
const pw = await askHidden("Database password: ");
if (!pw) { console.error("No password entered."); process.exit(1); }

for (const k of KEYS) {
  const v = text.match(lineRe(k))[1];
  const start = v.indexOf("://") + 3;
  const at = v.lastIndexOf("@");
  const cred = v.slice(start, at);
  const user = cred.includes(":") ? cred.slice(0, cred.indexOf(":")) : cred;
  const fixed = v.slice(0, start) + user + ":" + encodeURIComponent(pw) + v.slice(at);
  text = text.replace(lineRe(k), `${k}="${fixed}"`);
}
writeFileSync(envPath, text);
console.log("✓ Saved in both lines of .env");

// Check that Supabase accepts it.
const url = text.match(lineRe("ONLINE_DIRECT_URL"))[1];
const tmp = mkdtempSync(join(tmpdir(), "wp-"));
try {
  writeFileSync(join(tmp, "ping.sql"), "SELECT 1;");
  // Run Prisma's CLI with node directly (no shell), so characters like % & in the address stay untouched.
  const prismaCli = join(root, "node_modules", "prisma", "build", "index.js");
  execFileSync(process.execPath, [prismaCli, "db", "execute", "--url", url, "--file", join(tmp, "ping.sql")], { cwd: root, stdio: "pipe" });
  console.log("✅ Supabase accepted the password. Now run:  npm run go-online\n");
} catch (e) {
  const out = String(e.stdout || "") + String(e.stderr || "");
  console.log(out.includes("P1000")
    ? "❌ Supabase says the password is wrong. Reset it again in Supabase (Project Settings → Database → Reset database password), wait 1 minute, and run this again.\n"
    : "❌ Could not reach Supabase: " + out.split("\n").find((l) => l.includes("Error")) + "\n");
  process.exitCode = 1;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
