"use client";
// Extras that show only inside the WorkPing Android app: "New version available" and the auto-send setup card.
import { useState } from "react";
import { installApp, useAppUpdate, useAutoSend, type InstallProgress } from "@/lib/autosend";

/** Runs the app's own installer and says, in plain words, how far it got. */
function useInstaller() {
  const [progress, setProgress] = useState<InstallProgress | "starting">("");
  const start = async () => {
    setProgress("starting");
    const ok = await installApp(setProgress);
    if (!ok) location.href = "/WorkPing.apk"; // older app without the installer: download the file instead
  };
  const text =
    progress === "starting" || progress === "downloading"
      ? "⏳ Downloading the app… (keep WorkPing open)"
      : progress === "waiting"
        ? "👉 Android is asking: tap Update (or Install). WorkPing restarts by itself afterwards."
        : progress === "need-permission"
          ? "👉 Settings opened: turn on “Allow from this source” for WorkPing, come back, and tap the button again."
          : progress === "installed"
            ? "✅ Done. If the app didn't restart, close it and open it again."
            : progress === "cancelled"
              ? "It was cancelled. Tap the button again and choose Update."
              : progress.startsWith("failed")
                ? `❌ Couldn't install: ${progress.slice(8)}`
                : "";
  const busy = progress === "starting" || progress === "downloading" || progress === "waiting";
  return { start, text, busy };
}

export function UpdateBanner() {
  const update = useAppUpdate();
  const inst = useInstaller();
  if (!update) return null;
  if (update.installer)
    return (
      <div className="animate-pop rounded-2xl border-2 border-indigo-300 bg-indigo-50 p-4 text-indigo-900 shadow-sm">
        <p className="font-bold">🔄 New version of the WorkPing app</p>
        <p className="text-sm text-indigo-800/80">Tap Update now, then choose <b>Update</b>. Your login stays.</p>
        <button className="btn-primary mt-3" disabled={inst.busy} onClick={() => void inst.start()}>Update now</button>
        {inst.text && <p className="mt-2 text-sm">{inst.text}</p>}
      </div>
    );
  return (
    <a
      href="/WorkPing.apk"
      className="flex animate-pop items-center gap-3 rounded-2xl border-2 border-indigo-300 bg-indigo-50 p-4 text-indigo-900 shadow-sm"
    >
      <span className="text-2xl">🔄</span>
      <span className="flex-1">
        <b className="block">New version of the WorkPing app</b>
        <span className="text-sm text-indigo-800/80">Tap to download it, then tap the file and choose <b>Update</b>. Your login stays.</span>
      </span>
      <span className="font-bold">→</span>
    </a>
  );
}

/** In the Android app: one line saying whether auto-send works on this phone, and why not. */
export function AutoSendStatus({ auto }: { auto: ReturnType<typeof useAutoSend> }) {
  const s = auto.state;
  const android = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
  if (s.kind === "off") return null; // the big card shows instead
  if ((s.kind === "none" || s.kind === "loading") && !android) return null; // laptops and iPhones: auto-send isn't for them
  const build = "build" in s ? ` · app build ${s.build}` : "";
  const [tone, text] =
    s.kind === "loading"
      ? ["border-slate-200 bg-slate-50 text-slate-600", "⚡ Checking auto-send…"]
      : s.kind === "none"
      ? ["border-amber-300 bg-amber-50 text-amber-900", "⚡ You're using WorkPing in Chrome or a home-screen shortcut. Auto-send works only in the WorkPing app installed from the APK: open that app (the green W icon in your app list)."]
      : s.kind === "on"
      ? ["border-emerald-200 bg-emerald-50 text-emerald-900", "⚡ Auto-send is on: reports go to WhatsApp by themselves."]
      : s.kind === "no-whatsapp"
        ? ["border-red-200 bg-red-50 text-red-900", "⚡ Auto-send: WhatsApp isn't found on this phone. Install WhatsApp (or WhatsApp Business)."]
        : s.kind === "old-app"
          ? ["border-red-200 bg-red-50 text-red-900", "⚡ Auto-send isn't in this app yet. Download the newest app from /WorkPing.apk and choose Update."]
          : ["border-red-200 bg-red-50 text-red-900", `⚡ Auto-send problem: ${s.detail}`];
  return (
    <p className={`animate-fade-in rounded-xl border px-3 py-2 text-sm ${tone}`}>
      {text}
      <span className="text-xs opacity-60">{build}</span>
    </p>
  );
}

/** Asks the person to turn on auto-send once. Hidden when it's on, or where it can't work (browser, iPhone). */
export function AutoSendCard({ auto }: { auto: ReturnType<typeof useAutoSend> }) {
  const [help, setHelp] = useState(false);
  const inst = useInstaller();
  const st = auto.state;
  if (st.kind !== "off") return null;
  if (st.restricted && st.installer)
    return (
      <div className="animate-fade-up rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-amber-950 shadow-sm">
        <p className="font-bold">⚡ Turn on auto-send (one time, about 1 minute)</p>
        <p className="mt-1 text-sm text-amber-900/80">
          Then WorkPing sends your reports to the WhatsApp group <b>by itself</b>: no picking the group, no pressing Send.
        </p>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
          <li>Tap <b>Finish setup</b>. If Settings opens, turn on <b>Allow from this source</b> and come back.</li>
          <li>Android asks to update WorkPing: tap <b>Update</b>. The app restarts.</li>
          <li>Then tap <b>Open settings</b> on the card that appears and turn <b>WorkPing auto-send</b> on.</li>
        </ol>
        <button className="btn-primary mt-3" disabled={inst.busy} onClick={() => void inst.start()}>Finish setup</button>
        {inst.text && <p className="mt-2 animate-fade-in text-sm">{inst.text}</p>}
        <p className="mt-3 text-xs text-amber-900/60">Why: Android blocks the auto-send switch for apps installed from a downloaded file. This reinstalls WorkPing the way an app store does, which Android allows. ({st.info})</p>
      </div>
    );
  return (
    <div className="animate-fade-up rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-amber-950 shadow-sm">
      <p className="font-bold">⚡ Turn on auto-send (one time)</p>
      <p className="mt-1 text-sm text-amber-900/80">
        Then WorkPing sends your reports to the WhatsApp group <b>by itself</b>: no picking the group, no pressing Send.
      </p>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
        <li>Tap <b>Open settings</b> below.</li>
        <li>Tap <b>Installed apps</b> (or <b>Downloaded apps</b>), then <b>WorkPing auto-send</b>.</li>
        <li>Turn it <b>On</b> and tap <b>Allow</b>. Then come back here.</li>
      </ol>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn-primary" onClick={() => void auto.openSettings()}>Open settings</button>
        <button className="btn-secondary" onClick={() => setHelp((h) => !h)}>It’s greyed out / says “Restricted”</button>
      </div>
      {help && (
        <div className="mt-3 animate-fade-in rounded-xl bg-white/70 p-3 text-sm">
          {st.installer ? (
            <>
              <p>Android blocks the switch for apps installed from a downloaded file. Fix it with one tap (no ⋮ menu needed):</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>Tap <b>Fix it</b>. If Settings opens, turn on <b>Allow from this source</b> and come back, then tap <b>Fix it</b> again.</li>
                <li>Android asks to update WorkPing: tap <b>Update</b>. The app restarts.</li>
                <li>Tap <b>Open settings</b> and turn <b>WorkPing auto-send</b> on.</li>
              </ol>
              <button className="btn-primary mt-3" disabled={inst.busy} onClick={() => void inst.start()}>Fix it</button>
              {inst.text && <p className="mt-2 text-sm">{inst.text}</p>}
            </>
          ) : (
            <>
              <p>Android blocks this for apps not from the Play Store until you allow it once:</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>Tap <b>Open App info</b> below.</li>
                <li>Tap the <b>⋮</b> menu (top right) → <b>Allow restricted settings</b>.</li>
                <li>Go back, tap <b>Open settings</b> again and turn <b>WorkPing auto-send</b> on.</li>
              </ol>
              <button className="btn-secondary mt-3" onClick={() => void auto.openAppInfo()}>Open App info</button>
            </>
          )}
          <p className="mt-2 text-xs text-slate-400">{st.info}</p>
        </div>
      )}
      <p className="mt-3 text-xs text-amber-900/70">
        It only works for a few seconds while you send a report, and never reads your chats. If it ever can’t send, WhatsApp stays open so you can tap Send yourself.
      </p>
    </div>
  );
}

/** All the app notices in one place (used on pages that don't send reports themselves, like Admin). */
export function AppNotices() {
  const auto = useAutoSend();
  return (
    <div className="mb-5 space-y-3 empty:hidden">
      <UpdateBanner />
      <AutoSendCard auto={auto} />
      <AutoSendStatus auto={auto} />
    </div>
  );
}
