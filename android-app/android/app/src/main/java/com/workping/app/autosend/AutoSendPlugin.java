package com.workping.app.autosend;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

/**
 * Lets the WorkPing website (inside the app) use the auto-send helper:
 *   AutoSend.status()        → { enabled, whatsapp, build }
 *   AutoSend.openSettings()  → opens Settings → Accessibility
 *   AutoSend.openAppInfo()   → opens WorkPing's App info (for "Allow restricted settings")
 *   AutoSend.send({ text, group, config }) → { status: "sent" | "failed", reason }
 * See web/src/lib/autosend.ts.
 */
@CapacitorPlugin(name = "AutoSend")
public class AutoSendPlugin extends Plugin {

    private JSObject lastResult;

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("enabled", WaSendService.isOn());
        String wa = whatsApp(new SendConfig());
        r.put("whatsapp", wa == null ? JSONObject.NULL : wa);
        r.put("build", build());
        // For the one-time "Finish setup" (store-style reinstall, see SelfInstaller).
        r.put("installer", true);
        r.put("restricted", SelfInstaller.restricted(getContext()));
        r.put("source", SelfInstaller.source(getContext()));
        r.put("restrictedOp", SelfInstaller.restrictedOp(getContext()));
        r.put("android", Build.VERSION.SDK_INT);
        call.resolve(r);
    }

    /**
     * Installs the WorkPing app from url over itself, the way an app store does. Resolves right away with
     * { status: "started" } or { status: "need-permission" } (Settings for "Install unknown apps" was opened).
     */
    @PluginMethod
    public void installUpdate(PluginCall call) {
        String url = call.getString("url", "");
        if (url.isEmpty()) {
            call.reject("url is needed");
            return;
        }
        JSObject r = new JSObject();
        if (!SelfInstaller.canInstall(getContext())) {
            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                getContext().startActivity(i);
            } catch (Exception ignored) {
                // very old phones: nothing to open
            }
            r.put("status", "need-permission");
            call.resolve(r);
            return;
        }
        SelfInstaller.install(getContext(), url);
        r.put("status", "started");
        call.resolve(r);
    }

    /** What the installer did last: "", "downloading", "waiting", "installed", "cancelled" or "failed: …". */
    @PluginMethod
    public void installResult(PluginCall call) {
        JSObject r = new JSObject();
        r.put("message", SelfInstaller.lastMessage(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        open(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS), call);
    }

    @PluginMethod
    public void openAppInfo(PluginCall call) {
        open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName())), call);
    }

    /** The result of the last send (in case the page was busy when it finished). */
    @PluginMethod
    public void lastResult(PluginCall call) {
        JSObject r = lastResult;
        lastResult = null;
        call.resolve(r == null ? new JSObject() : r);
    }

    @PluginMethod
    public void send(PluginCall call) {
        String text = call.getString("text", "");
        String group = call.getString("group", "");
        if (text.trim().isEmpty() || group.trim().isEmpty()) {
            call.reject("text and group are needed");
            return;
        }
        SendConfig cfg = SendConfig.fromJson(call.getObject("config"));
        String wa = whatsApp(cfg);
        if (wa == null) {
            call.resolve(result(false, "no-whatsapp"));
            return;
        }
        final String id = call.getString("id", "");
        // Second way to open WhatsApp, used if the first one doesn't bring it on screen: the same
        // whatsapp://send link that the "Send via WhatsApp" button used (opens the same "Send to…" list).
        final Intent link = new Intent(Intent.ACTION_VIEW, Uri.parse("whatsapp://send?text=" + Uri.encode(text)));
        link.setPackage(wa);
        boolean started = WaSendService.start(cfg, group, text, (sent, reason, debug) -> {
            JSObject r = result(sent, reason);
            if (debug != null && !debug.isEmpty()) r.put("debug", debug);
            r.put("id", id);
            lastResult = r;
            call.resolve(r);
        }, () -> openOnScreen(link, "link"));
        if (!started) {
            call.resolve(result(false, "helper-off"));
            return;
        }
        // First way: WhatsApp's own "share text" screen ("Send to…"), with the report already written.
        Intent share = new Intent(Intent.ACTION_SEND);
        share.setType("text/plain");
        share.putExtra(Intent.EXTRA_TEXT, text);
        share.setPackage(wa);
        openOnScreen(share, "share");
    }

    /**
     * Opens WhatsApp from WorkPing's screen, exactly like a tap would (some phones silently block apps that
     * open other apps from a background thread). Notes the result for the "Details" box.
     */
    private void openOnScreen(Intent intent, String how) {
        android.app.Activity a = getActivity();
        Runnable go = () -> {
            try {
                if (a != null && !a.isFinishing()) {
                    a.startActivity(intent);
                } else {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(intent);
                }
                WaSendService.note("opened WhatsApp (" + how + ")");
            } catch (Exception e) {
                WaSendService.note("couldn't open WhatsApp (" + how + "): " + e.getClass().getSimpleName() + " " + e.getMessage());
            }
        };
        if (a != null) a.runOnUiThread(go);
        else go.run();
    }

    private JSObject result(boolean sent, String reason) {
        JSObject r = new JSObject();
        r.put("status", sent ? "sent" : "failed");
        if (reason != null) r.put("reason", reason);
        return r;
    }

    private String whatsApp(SendConfig cfg) {
        PackageManager pm = getContext().getPackageManager();
        for (String p : cfg.packages) {
            try {
                pm.getPackageInfo(p, 0);
                return p;
            } catch (PackageManager.NameNotFoundException ignored) {
                // not installed
            }
        }
        return null;
    }

    private long build() {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
        } catch (PackageManager.NameNotFoundException e) {
            return 0;
        }
    }

    private void open(Intent i, PluginCall call) {
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(i);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Could not open settings");
        }
    }
}
