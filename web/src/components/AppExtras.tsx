"use client";
// Extras that show only inside the WorkPing Android app: "New version available" and the auto-send setup card.
import { useState } from "react";
import { useAppUpdate, type useAutoSend } from "@/lib/autosend";

export function UpdateBanner() {
  const update = useAppUpdate();
  if (!update) return null;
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

/** Asks the person to turn on auto-send once. Hidden when it's on, or where it can't work (browser, iPhone). */
export function AutoSendCard({ auto }: { auto: ReturnType<typeof useAutoSend> }) {
  const [help, setHelp] = useState(false);
  const s = auto.state.kind;
  if (s !== "off") return null;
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
          <p>Android blocks this for apps not from the Play Store until you allow it once:</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Tap <b>Open App info</b> below.</li>
            <li>Tap the <b>⋮</b> menu (top right) → <b>Allow restricted settings</b> (confirm with your PIN or fingerprint).</li>
            <li>Go back, tap <b>Open settings</b> again and turn <b>WorkPing auto-send</b> on.</li>
          </ol>
          <p className="mt-2 text-xs text-slate-500">No ⋮ menu? Try once to turn it on first, then the menu appears.</p>
          <button className="btn-secondary mt-3" onClick={() => void auto.openAppInfo()}>Open App info</button>
        </div>
      )}
      <p className="mt-3 text-xs text-amber-900/70">
        It only works for a few seconds while you send a report, and never reads your chats. If it ever can’t send, WhatsApp stays open so you can tap Send yourself.
      </p>
    </div>
  );
}
