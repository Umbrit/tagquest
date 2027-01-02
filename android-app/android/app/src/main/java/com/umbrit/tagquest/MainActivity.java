package com.umbrit.tagquest;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

/**
 * The app's one screen: the live Tag Quest website (see capacitor.config.json, server.url) in a WebView, with
 * the TagQuest plugin for background GPS and the rest. Web updates reach the app the moment they are published.
 */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(TagQuestPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (bridge != null) {
            WebView wv = bridge.getWebView();
            // Keep the page's process important while it plays in the background.
            if (Build.VERSION.SDK_INT >= 26) wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }
        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    WebView wv = bridge != null ? bridge.getWebView() : null;
                    if (wv != null && wv.canGoBack()) {
                        wv.goBack();
                    } else if (GameService.isRunning()) {
                        // Mid-game, Back just puts the app behind; the game keeps going.
                        moveTaskToBack(true);
                    } else {
                        setEnabled(false);
                        getOnBackPressedDispatcher().onBackPressed();
                        setEnabled(true);
                    }
                }
            }
        );
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openLink(intent);
    }

    /**
     * Invite links: https://umbrit.github.io/tagquest/#/join/CODE (when the player lets the app open them) and
     * tagquest://join/CODE. Both open the game in the app.
     */
    private void openLink(Intent intent) {
        if (intent == null || bridge == null) return;
        Uri data = intent.getData();
        if (data == null) return;
        String site = bridge.getServerUrl();
        if (site == null) return;
        if (!site.endsWith("/")) site += "/";
        String target = null;
        if ("tagquest".equals(data.getScheme())) {
            String host = data.getHost();
            String path = data.getPath() == null ? "" : data.getPath().replaceAll("^/+", "");
            if ("join".equals(host) && path.matches("[A-Za-z0-9-]{4,12}")) target = site + "#/join/" + path;
            else target = site;
        } else if ("https".equals(data.getScheme()) && data.toString().startsWith(site)) {
            target = data.toString();
        }
        if (target != null) bridge.getWebView().loadUrl(target);
    }
}
