package com.umbrit.tagquest;

import android.annotation.SuppressLint;
import android.content.Context;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.location.LocationRequest;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import android.os.SystemClock;
import androidx.annotation.NonNull;
import java.util.List;
import java.util.concurrent.CopyOnWriteArraySet;

/**
 * The phone's position, straight from Android's location providers (no Google Play services needed).
 * Uses the platform's fused provider where there is one (Android 12+), plus GPS and network, and passes on
 * the useful fixes. One tracker serves the whole app: the plugin listens, and the game service keeps it alive
 * while the screen is off.
 */
final class LocationTracker implements LocationListener {

    interface Listener {
        void onFix(Location location);
    }

    private static LocationTracker instance;

    static synchronized LocationTracker get(Context context) {
        if (instance == null) instance = new LocationTracker(context.getApplicationContext());
        return instance;
    }

    private final Context context;
    private final LocationManager manager;
    private final CopyOnWriteArraySet<Listener> listeners = new CopyOnWriteArraySet<>();
    private boolean running = false;
    private Location last;
    private long lastAcceptedAt = 0;

    private LocationTracker(Context context) {
        this.context = context;
        this.manager = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
    }

    void addListener(Listener l) {
        listeners.add(l);
    }

    void removeListener(Listener l) {
        listeners.remove(l);
    }

    boolean isRunning() {
        return running;
    }

    Location last() {
        return last;
    }

    boolean isLocationEnabled() {
        if (manager == null) return false;
        if (Build.VERSION.SDK_INT >= 28) return manager.isLocationEnabled();
        return manager.isProviderEnabled(LocationManager.GPS_PROVIDER) || manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
    }

    /** Starts updates. Needs the location permission; returns false without it. */
    @SuppressLint("MissingPermission")
    synchronized boolean start() {
        if (running) return true;
        if (manager == null || !Permissions.hasLocation(context)) return false;
        List<String> providers = manager.getAllProviders();
        boolean any = false;
        try {
            if (Build.VERSION.SDK_INT >= 31 && providers.contains(LocationManager.FUSED_PROVIDER)) {
                LocationRequest req = new LocationRequest.Builder(1000)
                    .setQuality(LocationRequest.QUALITY_HIGH_ACCURACY)
                    .setMinUpdateIntervalMillis(500)
                    .build();
                manager.requestLocationUpdates(LocationManager.FUSED_PROVIDER, req, context.getMainExecutor(), this);
                any = true;
            }
        } catch (RuntimeException ignored) {}
        if (providers.contains(LocationManager.GPS_PROVIDER)) {
            try {
                manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000, 0f, this, Looper.getMainLooper());
                any = true;
            } catch (RuntimeException ignored) {}
        }
        if (providers.contains(LocationManager.NETWORK_PROVIDER)) {
            try {
                manager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 3000, 0f, this, Looper.getMainLooper());
                any = true;
            } catch (RuntimeException ignored) {}
        }
        running = any;
        if (any) {
            // A recent remembered fix gets the map on screen while the GPS warms up.
            Location best = null;
            for (String p : providers) {
                try {
                    Location l = manager.getLastKnownLocation(p);
                    if (l != null && ageMs(l) < 120_000 && (best == null || l.getAccuracy() < best.getAccuracy())) best = l;
                } catch (RuntimeException ignored) {}
            }
            if (best != null && last == null) deliver(best);
        }
        return any;
    }

    synchronized void stop() {
        if (!running) return;
        try {
            manager.removeUpdates(this);
        } catch (RuntimeException ignored) {}
        running = false;
    }

    private static long ageMs(Location l) {
        return (SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1_000_000L;
    }

    @Override
    public void onLocationChanged(@NonNull Location l) {
        long now = SystemClock.elapsedRealtime();
        // Several providers report at once: skip a much rougher fix while a good one is still fresh.
        if (last != null && now - lastAcceptedAt < 6000 && l.getAccuracy() > last.getAccuracy() * 2 + 10) return;
        deliver(l);
    }

    private void deliver(Location l) {
        last = l;
        lastAcceptedAt = SystemClock.elapsedRealtime();
        for (Listener x : listeners) {
            try {
                x.onFix(l);
            } catch (RuntimeException ignored) {}
        }
    }

    @Override
    public void onLocationChanged(@NonNull List<Location> locations) {
        for (Location l : locations) onLocationChanged(l);
    }

    @Override
    public void onProviderEnabled(@NonNull String provider) {}

    @Override
    public void onProviderDisabled(@NonNull String provider) {}

    @Override
    @Deprecated
    public void onStatusChanged(String provider, int status, Bundle extras) {}
}
