"use client";
// Shown in the Reminders card when the Chrome extension is not installed on this device (phones, or a laptop without it):
// 1) install WorkPing as an app, 2) turn on reminder notifications, 3) laptop hint about the extension.
import { useEffect, useState } from "react";
import { isIOS, isMobile, isNativeApp, useInstallPrompt, type usePushStatus } from "@/lib/push";
import { Spinner } from "@/components/ui";

type Push = ReturnType<typeof usePushStatus>;

export default function PhoneSetup({ push }: { push: Push }) {
  const { canInstall, installed, install } = useInstallPrompt();
  const [device, setDevice] = useState<{ mobile: boolean; ios: boolean; app: boolean } | null>(null);
  useEffect(() => setDevice({ mobile: isMobile(), ios: isIOS(), app: isNativeApp() }), []);
  // The Android app (with the alarm built in) is offered once it has been built and put on the website.
  const [apk, setApk] = useState(false);
  useEffect(() => {
    if (!device?.mobile || device.ios || device.app) return;
    fetch("/WorkPing.apk", { method: "HEAD" }).then((r) => setApk(r.ok)).catch(() => {});
  }, [device]);
  if (!device) return null;

  return (
    <div className="space-y-3">
      {/* 0. Android: the real WorkPing app, with the alarm sound built in */}
      {apk && (
        <div className="rounded-xl border-2 border-emerald-400 bg-emerald-50 p-3">
          <p className="text-sm font-bold text-emerald-900">⭐ Get the WorkPing Android app</p>
          <p className="mt-1 text-xs text-emerald-900/80">Best for Android: reminders ring with the WorkPing alarm even when the app is closed. Nothing to set up.</p>
          <a href="/WorkPing.apk" download="WorkPing.apk" className="btn-primary mt-2 w-full">Download the app</a>
          <ol className="mt-2 list-decimal space-y-0.5 pl-4 text-xs text-emerald-900/90">
            <li>Open the downloaded <b>WorkPing.apk</b>.</li>
            <li>If asked, tap <b>Settings</b> → allow installing from this source → go back → <b>Install</b>.</li>
            <li>If Play Protect warns, tap <b>More details</b> → <b>Install anyway</b>.</li>
            <li>Open WorkPing, log in and tap <b>Allow</b> for notifications.</li>
          </ol>
        </div>
      )}

      {/* 1. Install the app (phones) */}
      {device.mobile && !installed && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
          <p className="text-sm font-bold text-emerald-900">📲 Get the WorkPing app</p>
          {canInstall ? (
            <>
              <p className="mt-1 text-xs text-emerald-900/80">Add WorkPing to your home screen. It opens like a normal app.</p>
              <button className="btn-primary mt-2 w-full" onClick={install}>Install app</button>
            </>
          ) : device.ios ? (
            <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-xs text-emerald-900/90">
              <li>Open this page in <b>Safari</b>.</li>
              <li>Tap the <b>Share</b> button <span aria-hidden>(□↑)</span> at the bottom.</li>
              <li>Tap <b>Add to Home Screen</b> → <b>Add</b>.</li>
              <li>Open WorkPing from the new icon and log in.</li>
            </ol>
          ) : (
            <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-xs text-emerald-900/90">
              <li>Open this page in <b>Chrome</b>.</li>
              <li>Tap the menu <b>⋮</b> (top right).</li>
              <li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li>
            </ol>
          )}
        </div>
      )}

      {/* 2. Reminder notifications */}
      <div className="rounded-xl border border-slate-200 p-3">
        <p className="text-sm font-bold text-slate-800">🔔 Reminder notifications</p>
        {push.state === "loading" && <p className="mt-1 flex items-center gap-2 text-xs text-slate-500"><Spinner className="h-3 w-3" /> Checking…</p>}
        {push.state === "on" && (
          <>
            <p className="mt-1 text-xs font-medium text-emerald-700">
              ✓ On for this {device.app ? "phone" : "device"}. You&apos;ll get up to 3 reminders for each report, even when WorkPing is closed
              {device.app ? ", with the WorkPing alarm sound." : "."}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button className="btn-secondary py-1.5 text-xs" onClick={push.test} disabled={push.busy}>Send a test</button>
              <button className="btn-secondary py-1.5 text-xs" onClick={push.disable} disabled={push.busy}>Turn off</button>
            </div>
            {device.mobile && !device.ios && !device.app && (
              <details open className="mt-3 rounded-lg bg-emerald-50 p-2.5 text-xs text-slate-700">
                <summary className="cursor-pointer font-semibold text-emerald-800">🔊 Hear the WorkPing alarm even when the app is closed</summary>
                <ol className="mt-2 list-decimal space-y-1 pl-4">
                  <li>
                    <a href="/workping-alarm.wav" download="WorkPing alarm.wav" className="font-semibold text-emerald-700 underline">Download the WorkPing alarm</a> (5 seconds).
                  </li>
                  <li>Tap <b>Send a test</b>. When the reminder appears, press and hold it → <b>Settings</b> (⚙️).</li>
                  <li>Tap <b>Sound</b> → choose <b>WorkPing alarm</b> (on some phones: <b>+ Add</b> / <b>From files</b> → Downloads).</li>
                  <li>Make sure it is set to <b>Alerting</b> (not Silent).</li>
                </ol>
                <p className="mt-2 text-slate-500">Tapping or swiping the reminder stops the sound. The menus differ a little per phone brand.</p>
              </details>
            )}
            {device.ios && (
              <div className="mt-3 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
                <p className="font-semibold text-slate-800">🔔 Reminder sound on iPhone</p>
                <p className="mt-1">Reminders ring with your iPhone&apos;s notification sound, also when WorkPing is closed. To hear it, check:</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  <li>Settings → Notifications → <b>WorkPing</b> → <b>Sounds</b> is on.</li>
                  <li>The ring/silent switch is on ring, and no Focus / Do Not Disturb is on.</li>
                </ul>
              </div>
            )}
          </>
        )}
        {push.state === "off" && (
          <>
            <p className="mt-1 text-xs text-slate-600">Get a reminder at each report time – up to 3 times – even when WorkPing is closed. {device.app ? "Reminders ring with the WorkPing alarm, even when the app is closed." : device.mobile && !device.ios ? "After turning it on, you can set the WorkPing alarm as its sound." : `It uses your ${device.mobile ? "phone's" : "computer's"} normal notification sound.`}</p>
            <button className="btn-primary mt-2 w-full" onClick={push.enable} disabled={push.busy}>
              {push.busy ? <><Spinner /> Turning on…</> : "Turn on reminders"}
            </button>
          </>
        )}
        {push.state === "ios-install" && (
          <p className="mt-1 text-xs text-slate-600">On iPhone, reminders work only in the WorkPing <b>app</b>. Add it to your Home Screen (steps above), open it from the icon, then turn reminders on there. Needs iOS 16.4 or newer.</p>
        )}
        {push.state === "denied" && (
          <p className="mt-1 text-xs text-red-600">
            Notifications are blocked for WorkPing. {device.app ? "Open phone Settings → Apps → WorkPing → Notifications → turn them on, then reopen WorkPing." : device.ios ? "Open iPhone Settings → Notifications → WorkPing → Allow Notifications." : "Allow them in your browser's site settings (tap the lock icon next to the address), then reload."}
          </p>
        )}
        {push.state === "not-configured" && <p className="mt-1 text-xs text-amber-700">Reminder notifications are not set up on the server yet. Ask your admin to add the VAPID keys in Vercel and redeploy.</p>}
        {push.state === "unsupported" && <p className="mt-1 text-xs text-slate-500">This browser can&apos;t show reminders. Use Chrome (Android/laptop) or Safari (iPhone).</p>}
        {push.message && <p className="mt-2 text-xs font-medium text-slate-700">{push.message}</p>}
      </div>

      {/* 3. Laptop without the extension */}
      {!device.mobile && (
        <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
          💻 On a laptop, install the <a href="/setup" className="font-semibold text-emerald-700 underline">WorkPing Chrome extension</a> to send reports automatically and get alarms over any tab.
        </div>
      )}
    </div>
  );
}
