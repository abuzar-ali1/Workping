package com.workping.app.autosend;

import android.app.AppOpsManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Process;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Installs WorkPing over itself the way an app store does (Android's PackageInstaller "session", marked as a
 * store install). Android 13+ greys out Accessibility ("Restricted setting") only for apps installed from a
 * downloaded file, so after this one-time reinstall the "WorkPing auto-send" switch can be turned on normally,
 * with no "Allow restricted settings" menu and no computer. Later updates go the same way so it stays allowed.
 */
public final class SelfInstaller {

    private static final String PREFS = "workping_installer";
    static final String ACTION = "com.workping.app.INSTALL_RESULT";

    private SelfInstaller() {}

    /** True when WorkPing may install apps ("Install unknown apps" allowed for WorkPing). */
    public static boolean canInstall(Context c) {
        return Build.VERSION.SDK_INT < 26 || c.getPackageManager().canRequestPackageInstalls();
    }

    /** How Android thinks WorkPing was installed: 2 = app store, 3 = local file, 4 = downloaded file; -1 = unknown. */
    public static int source(Context c) {
        if (Build.VERSION.SDK_INT < 33) return -1;
        try {
            return c.getPackageManager().getInstallSourceInfo(c.getPackageName()).getPackageSource();
        } catch (PackageManager.NameNotFoundException e) {
            return -1;
        }
    }

    /** The "restricted settings" switch Android keeps for WorkPing: "allowed", "blocked", or "unknown". */
    public static String restrictedOp(Context c) {
        if (Build.VERSION.SDK_INT < 33) return "allowed";
        try {
            AppOpsManager ops = (AppOpsManager) c.getSystemService(Context.APP_OPS_SERVICE);
            int mode = ops.unsafeCheckOpNoThrow("android:access_restricted_settings", Process.myUid(), c.getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED || mode == AppOpsManager.MODE_DEFAULT ? "allowed" : "blocked";
        } catch (Exception e) {
            return "unknown";
        }
    }

    /** Whether Android is likely to grey out the auto-send switch for WorkPing. */
    public static boolean restricted(Context c) {
        if (Build.VERSION.SDK_INT < 33) return false;
        // Either sign counts: newer Android (15+) may block by install source without using the old switch.
        if (restrictedOp(c).equals("blocked")) return true;
        int s = source(c);
        return s == 3 || s == 4;
    }

    /** Downloads the APK at url and installs it over WorkPing. Progress and errors go to lastMessage(). */
    public static void install(Context context, String url) {
        Context c = context.getApplicationContext();
        save(c, "downloading");
        new Thread(() -> {
            PackageInstaller.Session session = null;
            try {
                PackageInstaller installer = c.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(c.getPackageName());
                if (Build.VERSION.SDK_INT >= 33) params.setPackageSource(PackageInstaller.PACKAGE_SOURCE_STORE);
                int id = installer.createSession(params);
                session = installer.openSession(id);

                HttpURLConnection http = (HttpURLConnection) new URL(url).openConnection();
                http.setConnectTimeout(20000);
                http.setReadTimeout(60000);
                http.setInstanceFollowRedirects(true);
                if (http.getResponseCode() != 200) throw new Exception("download failed (HTTP " + http.getResponseCode() + ")");
                long size = http.getContentLengthLong();
                try (InputStream in = http.getInputStream(); OutputStream out = session.openWrite("WorkPing.apk", 0, size)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    session.fsync(out);
                } finally {
                    http.disconnect();
                }

                save(c, "waiting");
                Intent done = new Intent(ACTION).setPackage(c.getPackageName()).setClass(c, ResultReceiver.class);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                PendingIntent pi = PendingIntent.getBroadcast(c, id, done, flags);
                session.commit(pi.getIntentSender());
                session.close();
                session = null;
            } catch (Exception e) {
                if (session != null) session.abandon();
                save(c, "failed: " + e.getClass().getSimpleName() + " " + e.getMessage());
            }
        }, "workping-installer").start();
    }

    /** The last thing the installer did: "", "downloading", "waiting", "installed", "cancelled" or "failed: …". */
    public static String lastMessage(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("last", "");
    }

    static void save(Context c, String message) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        p.edit().putString("last", message).apply();
    }

    /** Android's answer to the install: shows its "Update this app?" screen, then reports the result. */
    public static class ResultReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent intent) {
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                if (confirm != null) {
                    confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    try {
                        c.startActivity(confirm);
                        save(c, "waiting");
                    } catch (Exception e) {
                        save(c, "failed: couldn't show the install screen (" + e.getMessage() + ")");
                    }
                }
                return;
            }
            if (status == PackageInstaller.STATUS_SUCCESS) save(c, "installed");
            else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) save(c, "cancelled");
            else save(c, "failed: " + intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) + " (code " + status + ")");
        }
    }
}
