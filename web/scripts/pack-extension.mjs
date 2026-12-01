// Zips the Chrome extension into public/WorkPing-extension.zip,
// so employees can download it from the WorkPing website (the /setup page).
// Run this every time you change anything in the extension folder, then deploy again.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const extDir = join(web, "..", "extension");
const out = join(web, "public", "WorkPing-extension.zip");

if (!existsSync(join(extDir, "manifest.json"))) throw new Error("Extension folder not found at " + extDir);
const { version } = JSON.parse(readFileSync(join(extDir, "manifest.json"), "utf8"));

rmSync(out, { force: true });
// Windows 10+ and macOS ship bsdtar, which can write zip files. Inside the zip the folder is called "WorkPing-extension".
// On Windows, use Windows' own tar (Git's tar can't write zip files).
const tar = process.platform === "win32" ? join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
const tmp = mkdtempSync(join(tmpdir(), "workping-pack-"));
try {
  cpSync(extDir, join(tmp, "WorkPing-extension"), { recursive: true });
  execFileSync(tar, ["-a", "-c", "-f", out, "-C", tmp, "WorkPing-extension"], { stdio: "inherit" });
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`Packed extension v${version} → public/WorkPing-extension.zip (${Math.round(statSync(out).size / 1024)} KB)`);
