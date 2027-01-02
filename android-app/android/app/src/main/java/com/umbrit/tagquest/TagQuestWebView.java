package com.umbrit.tagquest;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;
import com.getcapacitor.CapacitorWebView;

/**
 * Capacitor's WebView, which stays "on screen" for the page while a game runs. Otherwise the page goes to the
 * background when the phone locks or another app opens, and the browser engine slows its timers right down, so
 * the host's phone would stop refereeing and players would stop sending their position. The game service keeps
 * the app process, GPS and network alive; this keeps the page itself running at full speed.
 */
public class TagQuestWebView extends CapacitorWebView {

    private static volatile boolean keepAlive = false;
    private static TagQuestWebView current;

    private int realWindowVisibility = View.VISIBLE;

    public TagQuestWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
        current = this;
    }

    static boolean isKeptAlive() {
        return keepAlive;
    }

    /** Called on the main thread when a game starts or ends. */
    static void setKeepAlive(boolean on) {
        keepAlive = on;
        TagQuestWebView v = current;
        if (v != null) v.applyVisibility();
    }

    /** Whether the app is really on screen (whatever the page is told). */
    static boolean isReallyVisible() {
        TagQuestWebView v = current;
        return v != null && v.realWindowVisibility == View.VISIBLE;
    }

    private void applyVisibility() {
        super.onWindowVisibilityChanged(keepAlive ? View.VISIBLE : realWindowVisibility);
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        realWindowVisibility = visibility;
        super.onWindowVisibilityChanged(keepAlive ? View.VISIBLE : visibility);
    }

    @Override
    public void onVisibilityAggregated(boolean isVisible) {
        super.onVisibilityAggregated(keepAlive || isVisible);
    }
}
