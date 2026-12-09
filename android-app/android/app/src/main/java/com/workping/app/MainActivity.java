package com.workping.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.workping.app.autosend.AutoSendPlugin;

public class MainActivity extends BridgeActivity {

    /**
     * The channel every WorkPing reminder uses. Its sound is the WorkPing alarm (res/raw/workping_alarm.wav),
     * built into the app, so employees don't have to set anything up.
     * Android never lets an app change a channel's sound later: to change the sound, use a new id (…_v2)
     * here, in AndroidManifest.xml and in the server (web/src/lib/fcm.ts).
     */
    public static final String CHANNEL_ID = "workping_alarm_v1";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AutoSendPlugin.class); // the WhatsApp auto-send helper (autosend/)
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        createReminderChannel();
    }

    private void createReminderChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;

        Uri sound = Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + getPackageName() + "/" + R.raw.workping_alarm);
        AudioAttributes audio = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();

        NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Report reminders", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("The 3 reminders for each report, with the WorkPing alarm sound.");
        ch.setSound(sound, audio);
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[] { 0, 500, 250, 500, 250, 500 });
        ch.enableLights(true);
        ch.setLightColor(0xFF059669);
        nm.createNotificationChannel(ch);
    }
}
