package com.umbrit.tagquest;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.location.Location;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.WindowManager;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import org.json.JSONException;

/**
 * What the Tag Quest website can ask of the Android app (window.Capacitor.Plugins.TagQuest):
 * GPS that keeps going with the screen off, a "game in progress" service, keeping the screen on, vibration,
 * and the app's own version, so the site can tell an out-of-date app to update.
 * Events: "location" (a GPS fix).
 */
@CapacitorPlugin(
    name = "TagQuest",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }),
        @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO }),
        @Permission(alias = "camera", strings = { Manifest.permission.CAMERA })
    }
)
public class TagQuestPlugin extends Plugin implements LocationTracker.Listener {

    /** The website wants positions (it asked with startLocation and hasn't called stopLocation). */
    private boolean wantLocation = false;

    @Override
    public void load() {
        LocationTracker.get(getContext()).addListener(this);
        GameService.createChannel(getContext());
        for (GameService.AlertKind k : GameService.AlertKind.values()) GameService.createAlertChannel(getContext(), k);
    }

    @Override
    protected void handleOnDestroy() {
        LocationTracker.get(getContext()).removeListener(this);
        // The page is gone, so nothing would referee or report: end the game service with it.
        if (getActivity() != null && getActivity().isFinishing()) {
            routeAudio(false);
            stopService();
        }
    }

    @Override
    protected void handleOnStop() {
        // In the background without a game, GPS is just using battery.
        if (!GameService.isRunning()) LocationTracker.get(getContext()).stop();
    }

    @Override
    protected void handleOnStart() {
        if (wantLocation) LocationTracker.get(getContext()).start();
    }

    // ---------- about the app ----------

    @PluginMethod
    public void info(PluginCall call) {
        Context c = getContext();
        JSObject r = new JSObject();
        try {
            PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            r.put("versionName", pi.versionName);
            r.put("versionCode", Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode);
        } catch (Exception e) {
            r.put("versionName", "?");
            r.put("versionCode", 0);
        }
        r.put("sdk", Build.VERSION.SDK_INT);
        r.put("manufacturer", Build.MANUFACTURER);
        r.put("model", Build.MODEL);
        r.put("gameRunning", GameService.isRunning());
        r.put("locationEnabled", LocationTracker.get(c).isLocationEnabled());
        r.put("location", Permissions.hasLocation(c));
        r.put("preciseLocation", Permissions.hasPreciseLocation(c));
        r.put("notifications", Permissions.notificationsAllowed(c));
        PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
        r.put("batteryUnrestricted", pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName()));
        r.put("visible", TagQuestWebView.isReallyVisible());
        r.put("mic", Permissions.hasMic(c));
        r.put("camera", Permissions.hasCamera(c));
        r.put("site", getBridge().getServerUrl());
        call.resolve(r);
    }

    // ---------- location ----------

    @PluginMethod
    public void requestLocation(PluginCall call) {
        // With only approximate location, asking again offers the switch to precise.
        if (Permissions.hasPreciseLocation(getContext())) {
            call.resolve(permissionResult());
            return;
        }
        requestPermissionForAlias("location", call, "locationAnswered");
    }

    @PermissionCallback
    private void locationAnswered(PluginCall call) {
        call.resolve(permissionResult());
    }

    private JSObject permissionResult() {
        JSObject r = new JSObject();
        boolean granted = Permissions.hasLocation(getContext());
        r.put("granted", granted);
        r.put("precise", Permissions.hasPreciseLocation(getContext()));
        // Android stops showing the prompt after two refusals; the site then points to the app's settings.
        r.put("state", granted ? "granted" : getPermissionState("location") == PermissionState.DENIED ? "denied" : "prompt");
        r.put("locationEnabled", LocationTracker.get(getContext()).isLocationEnabled());
        return r;
    }

    @PluginMethod
    public void startLocation(PluginCall call) {
        if (!Permissions.hasLocation(getContext())) {
            call.reject("Location permission is not granted", "denied");
            return;
        }
        wantLocation = true;
        LocationTracker t = LocationTracker.get(getContext());
        boolean ok = t.start();
        JSObject r = new JSObject();
        r.put("started", ok);
        r.put("locationEnabled", t.isLocationEnabled());
        Location last = t.last();
        if (last != null) r.put("last", fixJson(last));
        call.resolve(r);
    }

    @PluginMethod
    public void stopLocation(PluginCall call) {
        wantLocation = false;
        if (!GameService.isRunning()) LocationTracker.get(getContext()).stop();
        call.resolve();
    }

    @Override
    public void onFix(Location l) {
        notifyListeners("location", fixJson(l));
    }

    private static JSObject fixJson(Location l) {
        JSObject o = new JSObject();
        o.put("lat", l.getLatitude());
        o.put("lng", l.getLongitude());
        o.put("acc", l.hasAccuracy() ? l.getAccuracy() : 50);
        if (l.hasSpeed()) o.put("spd", l.getSpeed());
        if (l.hasBearing()) o.put("hdg", l.getBearing());
        if (l.hasAltitude()) o.put("alt", l.getAltitude());
        o.put("fixTime", l.getTime());
        o.put("t", System.currentTimeMillis());
        o.put("provider", l.getProvider());
        return o;
    }

    // ---------- microphone and camera ----------

    /**
     * Android's prompt for the microphone or the camera (app 1.4.0+), before the page opens it. The page alone can't
     * tell a "no" from a prompt Android no longer shows; state "denied" means only the app's settings can undo it.
     */
    @PluginMethod
    public void requestMedia(PluginCall call) {
        String what = call.getString("what", "");
        if (!"mic".equals(what) && !"camera".equals(what)) {
            call.reject("Unknown permission");
            return;
        }
        if (getPermissionState(what) == PermissionState.GRANTED) {
            call.resolve(mediaResult(what));
            return;
        }
        requestPermissionForAlias(what, call, "mediaAnswered");
    }

    @PermissionCallback
    private void mediaAnswered(PluginCall call) {
        call.resolve(mediaResult(call.getString("what", "mic")));
    }

    private JSObject mediaResult(String what) {
        PermissionState s = getPermissionState(what);
        JSObject r = new JSObject();
        r.put("granted", s == PermissionState.GRANTED);
        r.put("state", s == PermissionState.GRANTED ? "granted" : s == PermissionState.DENIED ? "denied" : "prompt");
        return r;
    }

    // ---------- the game service ----------

    @PluginMethod
    public void startGame(PluginCall call) {
        Context c = getContext();
        if (!Permissions.hasLocation(c)) {
            call.reject("Location permission is not granted", "denied");
            return;
        }
        Intent i = new Intent(c, GameService.class);
        i.putExtra(GameService.EXTRA_TITLE, call.getString("title", ""));
        i.putExtra(GameService.EXTRA_TEXT, call.getString("text", ""));
        i.putExtra(GameService.EXTRA_ENDS_AT, endsAt(call));
        try {
            ContextCompat.startForegroundService(c, i);
        } catch (RuntimeException e) {
            // Android refuses to start it from the background; the site tries again when it's back on screen.
            JSObject r = new JSObject();
            r.put("started", false);
            r.put("reason", e.getClass().getSimpleName());
            call.resolve(r);
            return;
        }
        wantLocation = true;
        LocationTracker.get(c).start();
        getBridge().executeOnMainThread(() -> TagQuestWebView.setKeepAlive(true));
        JSObject r = new JSObject();
        r.put("started", true);
        call.resolve(r);
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void updateGame(PluginCall call) {
        long endsAt = endsAt(call);
        // Also kept for a restart of the service (joining or leaving voice chat), which used to bring back the old text.
        GameService.setLast(call.getString("title", ""), call.getString("text", ""), endsAt);
        if (GameService.isRunning() && Permissions.notificationsAllowed(getContext())) {
            NotificationManagerCompat.from(getContext()).notify(
                GameService.NOTIFICATION_ID,
                GameService.build(getContext(), call.getString("title", ""), call.getString("text", ""), endsAt)
            );
        }
        call.resolve();
    }

    /** endsAt (app 1.3.0+): wall-clock ms the "game on" notification counts down to (the head start or round end). */
    private static long endsAt(PluginCall call) {
        // A big whole number arrives as a Long, which getDouble() doesn't read: ask the JSON for a long.
        return Math.max(0, call.getData().optLong("endsAt", 0));
    }

    @PluginMethod
    public void stopGame(PluginCall call) {
        stopService();
        call.resolve();
    }

    private void stopService() {
        Context c = getContext();
        GameService.micWanted = false;
        c.stopService(new Intent(c, GameService.class));
        if (getBridge() != null) getBridge().executeOnMainThread(() -> TagQuestWebView.setKeepAlive(false));
        else TagQuestWebView.setKeepAlive(false);
        if (getActivity() == null || !TagQuestWebView.isReallyVisible()) LocationTracker.get(c).stop();
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject r = new JSObject();
            r.put("granted", Permissions.notificationsAllowed(getContext()));
            call.resolve(r);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsAnswered");
    }

    @PermissionCallback
    private void notificationsAnswered(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", Permissions.notificationsAllowed(getContext()));
        call.resolve(r);
    }

    // ---------- voice chat and alerts ----------

    /**
     * The player joined (on: true) or left a team voice call. While in one, the game service also counts as a
     * microphone service, so the call keeps going with the screen off, and the call plays on the loudspeaker
     * (or a headset, when one is connected) like a walkie-talkie.
     */
    @PluginMethod
    public void voice(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        Context c = getContext();
        GameService.micWanted = on;
        if (GameService.isRunning() && TagQuestWebView.isReallyVisible()) {
            try {
                ContextCompat.startForegroundService(c, new Intent(c, GameService.class));
            } catch (RuntimeException ignored) {}
        }
        routeAudio(on);
        JSObject r = new JSObject();
        r.put("mic", Permissions.hasMic(c));
        call.resolve(r);
    }

    @SuppressWarnings("deprecation")
    private void routeAudio(boolean call) {
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return;
        try {
            if (!call) {
                if (Build.VERSION.SDK_INT >= 31) am.clearCommunicationDevice();
                else am.setSpeakerphoneOn(false);
                am.setMode(AudioManager.MODE_NORMAL);
                return;
            }
            am.setMode(AudioManager.MODE_IN_COMMUNICATION);
            if (Build.VERSION.SDK_INT >= 31) {
                AudioDeviceInfo pick = null;
                for (AudioDeviceInfo d : am.getAvailableCommunicationDevices()) {
                    int t = d.getType();
                    boolean headset =
                        t == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                        t == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                        t == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                        t == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                        t == AudioDeviceInfo.TYPE_USB_HEADSET;
                    if (headset) {
                        pick = d;
                        break;
                    }
                    if (t == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER && pick == null) pick = d;
                }
                if (pick != null) am.setCommunicationDevice(pick);
            } else {
                boolean headset = am.isWiredHeadsetOn() || am.isBluetoothScoOn() || am.isBluetoothA2dpOn();
                am.setSpeakerphoneOn(!headset);
            }
        } catch (RuntimeException ignored) {}
    }

    /** When the last alert notification went up (its own buzz stands in for the page's). */
    private static volatile long lastAlertAt = 0;

    /**
     * A game alert (a tag, a ping, the zone, the round, a message to everyone) as a pop-up notification, only while
     * the app is off screen: with the phone locked it shows on the lock screen and buzzes. kind (app 1.3.0+): tag,
     * ping, zone, round or msg picks the channel, the buzz and the slot, so different alerts don't replace each other.
     */
    @SuppressLint("MissingPermission")
    @PluginMethod
    public void alert(PluginCall call) {
        Context c = getContext();
        boolean shown = false;
        GameService.AlertKind kind = GameService.AlertKind.of(call.getString("kind", null));
        if (!TagQuestWebView.isReallyVisible() && GameService.alertsOn(c, kind)) {
            String title = call.getString("title", "Tag Quest");
            String text = call.getString("text", "");
            NotificationManagerCompat.from(c).notify(kind.id, GameService.buildAlert(c, kind, title, text));
            lastAlertAt = System.currentTimeMillis();
            shown = true;
        }
        JSObject r = new JSObject();
        r.put("shown", shown);
        r.put("kind", kind.channel);
        call.resolve(r);
    }

    // ---------- screen and vibration ----------

    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        getBridge().executeOnMainThread(() -> {
            if (getActivity() == null) return;
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
        call.resolve();
    }

    @SuppressWarnings("deprecation")
    @PluginMethod
    public void vibrate(PluginCall call) {
        // Off screen in a game, alerts arrive as notifications that buzz by themselves (and respect silent mode and
        // Do Not Disturb). The page asks for the buzz just before the alert, so hold it a moment and drop it if an
        // alert notification goes up meanwhile; otherwise (a small cue with no notification) buzz as usual.
        if (GameService.isRunning() && !TagQuestWebView.isReallyVisible()) {
            final long asked = System.currentTimeMillis();
            final PluginCall held = call;
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
                if (lastAlertAt >= asked - 50) held.resolve();
                else buzz(held);
            }, 400);
            return;
        }
        buzz(call);
    }

    @SuppressWarnings("deprecation")
    private void buzz(PluginCall call) {
        JSArray arr = call.getArray("pattern");
        long[] timings;
        try {
            if (arr == null || arr.length() == 0) timings = new long[] { 0, 200 };
            else {
                // The web's pattern is on, off, on…; Android's starts with a pause.
                timings = new long[arr.length() + 1];
                timings[0] = 0;
                for (int i = 0; i < arr.length(); i++) timings[i + 1] = Math.max(0, Math.min(5000, arr.getLong(i)));
            }
        } catch (JSONException e) {
            timings = new long[] { 0, 200 };
        }
        Vibrator v;
        if (Build.VERSION.SDK_INT >= 31) {
            VibratorManager vm = (VibratorManager) getContext().getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            v = vm != null ? vm.getDefaultVibrator() : null;
        } else v = (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
        if (v == null || !v.hasVibrator()) {
            call.resolve();
            return;
        }
        try {
            v.vibrate(VibrationEffect.createWaveform(timings, -1));
        } catch (RuntimeException ignored) {}
        call.resolve();
    }

    // ---------- settings shortcuts ----------

    @SuppressLint("BatteryLife")
    @PluginMethod
    public void openSettings(PluginCall call) {
        String what = call.getString("what", "app");
        Context c = getContext();
        String pkg = c.getPackageName();
        Intent i;
        switch (what == null ? "app" : what) {
            case "battery":
                PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
                if (pm != null && !pm.isIgnoringBatteryOptimizations(pkg)) {
                    i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + pkg));
                } else i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                break;
            case "location":
                i = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
                break;
            case "notifications":
                if (Build.VERSION.SDK_INT >= 26) {
                    i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
                } else i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg));
                break;
            default:
                i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg));
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            c.startActivity(i);
        } catch (ActivityNotFoundException e) {
            try {
                c.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (ActivityNotFoundException ignored) {}
        }
        call.resolve();
    }

    // ---------- sharing files (app 1.2.0+: the round recap video) ----------

    /** A safe file name: letters, digits, dots, dashes and underscores only. */
    private static String fileName(String name, String fallback) {
        String n = name == null ? "" : name.replaceAll("[^A-Za-z0-9._-]", "");
        return n.isEmpty() || n.startsWith(".") ? fallback : n;
    }

    /** Android's share sheet for a file the page made (data: base64). WebView has no navigator.share. */
    @PluginMethod
    public void shareFile(PluginCall call) {
        String data = call.getString("data");
        if (data == null || data.isEmpty()) {
            call.reject("No file to share");
            return;
        }
        String name = fileName(call.getString("name"), "tag-quest.mp4");
        String mime = call.getString("mime", "video/mp4");
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            File dir = new File(getContext().getCacheDir(), "share");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("No cache folder");
            File f = new File(dir, name);
            try (FileOutputStream o = new FileOutputStream(f)) {
                o.write(bytes);
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent send = new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            String text = call.getString("text");
            if (text != null && !text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
            Intent chooser = Intent.createChooser(send, call.getString("title", "Share"));
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (getActivity() != null) getActivity().startActivity(chooser);
            else getContext().startActivity(chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            JSObject r = new JSObject();
            r.put("shared", true);
            call.resolve(r);
        } catch (IOException | IllegalArgumentException | ActivityNotFoundException e) {
            call.reject("Couldn't share: " + e.getMessage());
        }
    }

    /** Saves a video the page made into the phone's gallery (Movies/Tag Quest). Android 10+; older phones get saved: false. */
    @PluginMethod
    public void saveVideo(PluginCall call) {
        String data = call.getString("data");
        if (data == null || data.isEmpty()) {
            call.reject("No video to save");
            return;
        }
        JSObject r = new JSObject();
        if (Build.VERSION.SDK_INT < 29) {
            r.put("saved", false);
            call.resolve(r);
            return;
        }
        String name = fileName(call.getString("name"), "tag-quest.mp4");
        String mime = call.getString("mime", "video/mp4");
        ContentResolver cr = getContext().getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.Video.Media.DISPLAY_NAME, name);
        v.put(MediaStore.Video.Media.MIME_TYPE, mime);
        v.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/Tag Quest");
        v.put(MediaStore.Video.Media.IS_PENDING, 1);
        Uri uri = null;
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            uri = cr.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
            if (uri == null) throw new IOException("The gallery refused the file");
            try (OutputStream o = cr.openOutputStream(uri)) {
                if (o == null) throw new IOException("Can't write the file");
                o.write(bytes);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Video.Media.IS_PENDING, 0);
            cr.update(uri, done, null, null);
            r.put("saved", true);
            call.resolve(r);
        } catch (IOException | IllegalArgumentException | SecurityException e) {
            if (uri != null) {
                try {
                    cr.delete(uri, null, null);
                } catch (RuntimeException ignored) {}
            }
            call.reject("Couldn't save: " + e.getMessage());
        }
    }
}
