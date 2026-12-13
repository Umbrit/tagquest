package com.umbrit.tagquest;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * Runs while the player is in a game (lobby or round). It shows the "game in progress" notification Android
 * requires, and keeps the app's process, GPS, CPU and Wi-Fi awake, so the game carries on with the screen off or
 * another app open. It stops when the player leaves the game, or swipes the app away.
 */
public class GameService extends Service {

    static final String CHANNEL_ID = "game";
    static final int NOTIFICATION_ID = 7;
    static final String EXTRA_TITLE = "title";
    static final String EXTRA_TEXT = "text";
    static final String ALERT_CHANNEL_ID = "alerts";
    static final int ALERT_ID = 8;

    private static volatile boolean running = false;
    /** The player is in a team voice call (set by the plugin; the service then also counts as a microphone service). */
    static volatile boolean micWanted = false;
    private static String lastTitle = null;
    private static String lastText = null;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    static boolean isRunning() {
        return running;
    }

    static void createChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL_ID, c.getString(R.string.channel_game), NotificationManager.IMPORTANCE_LOW);
        ch.setDescription(c.getString(R.string.channel_game_description));
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    /** Loud channel for game alerts (tags, pings, messages to everyone) while the app is off screen. */
    static void createAlertChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(ALERT_CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(ALERT_CHANNEL_ID, c.getString(R.string.channel_alerts), NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription(c.getString(R.string.channel_alerts_description));
        ch.enableVibration(true);
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    static Notification buildAlert(Context c, String title, String text) {
        createAlertChannel(c);
        Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        PendingIntent pi = PendingIntent.getActivity(c, 1, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(c, ALERT_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_tagquest)
            .setColor(0xFF2F6BFF)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setTimeoutAfter(60_000)
            .build();
    }

    static Notification build(Context c, String title, String text) {
        createChannel(c);
        Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        PendingIntent pi = PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(c, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_tagquest)
            .setColor(0xFF2F6BFF)
            .setContentTitle(title == null || title.isEmpty() ? c.getString(R.string.game_running_title) : title)
            .setContentText(text == null || text.isEmpty() ? c.getString(R.string.game_running_text) : text)
            .setContentIntent(pi)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String title = intent != null ? intent.getStringExtra(EXTRA_TITLE) : null;
        String text = intent != null ? intent.getStringExtra(EXTRA_TEXT) : null;
        // A restart just to change the mic keeps the last notification text.
        if (intent != null && intent.hasExtra(EXTRA_TITLE)) {
            lastTitle = title;
            lastText = text;
        } else {
            title = lastTitle;
            text = lastText;
        }
        boolean mic = micWanted && Permissions.hasMic(this);
        Notification n = build(this, title, text);
        int type = Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0;
        // In a team call: the mic keeps working with the screen off (Android 11+ needs the service to say so).
        if (mic && Build.VERSION.SDK_INT >= 30) type |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, n, type);
        } catch (RuntimeException e) {
            if (mic) {
                // The mic type was refused (no permission, or the app is off screen): carry on with GPS only.
                try {
                    ServiceCompat.startForeground(this, NOTIFICATION_ID, n, Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0);
                    running = true;
                    acquireLocks();
                    LocationTracker.get(this).start();
                    return START_NOT_STICKY;
                } catch (RuntimeException ignored) {}
            }
            // Not allowed right now (no location permission, or started from the background): give up quietly.
            running = false;
            stopSelf();
            return START_NOT_STICKY;
        }
        running = true;
        acquireLocks();
        LocationTracker.get(this).start();
        return START_NOT_STICKY;
    }

    @SuppressWarnings("deprecation")
    private void acquireLocks() {
        if (wakeLock == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "TagQuest:game");
                wakeLock.setReferenceCounted(false);
            }
        }
        // A round lasts at most a few hours; the lock lets go by itself after that, just in case.
        if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire(6 * 3600_000L);
        if (wifiLock == null) {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "TagQuest:game");
                wifiLock.setReferenceCounted(false);
            }
        }
        if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (RuntimeException ignored) {}
        try {
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        } catch (RuntimeException ignored) {}
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Swiping the app away ends the game on this phone.
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        releaseLocks();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
