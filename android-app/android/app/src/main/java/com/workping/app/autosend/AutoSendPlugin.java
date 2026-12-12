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
        boolean started = WaSendService.start(cfg, group, text, (sent, reason, debug) -> {
            JSObject r = result(sent, reason);
            if (debug != null && !debug.isEmpty()) r.put("debug", debug);
            r.put("id", id);
            lastResult = r;
            call.resolve(r);
        });
        if (!started) {
            call.resolve(result(false, "helper-off"));
            return;
        }
        // WhatsApp's own "share text" screen ("Send to…"), with the report already written.
        Intent share = new Intent(Intent.ACTION_SEND);
        share.setType("text/plain");
        share.putExtra(Intent.EXTRA_TEXT, text);
        share.setPackage(wa);
        share.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(share);
        } catch (ActivityNotFoundException e) {
            WaSendService.cancel();
            call.resolve(result(false, "no-whatsapp"));
        }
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
