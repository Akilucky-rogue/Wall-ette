package com.wallette.app;

import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Base64;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import com.google.firebase.crashlytics.FirebaseCrashlytics;
import org.json.JSONException;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;

public class MainActivity extends BridgeActivity {

    // When this process last recovered from losing the WebView's renderer
    // (elapsedRealtime ms; -1 = never). Static, so it outlives recreate().
    private static long lastRendererLoss = -1;

    // Behind the navigation buttons on Android 7, which can only draw them
    // white (androidx's default dark scrim).
    private static final int DARK_SCRIM = Color.argb(0x80, 0x1b, 0x1b, 0x1b);

    /**
     * The app is in front (resumed): it reads payments from your apps itself
     * then, so the phone doesn't in the background (CaptureJob, from 1.10.0).
     */
    static volatile boolean inFront = false;

    /** Debug and test builds: a notices job's answer to post once the app leaves the front (takeTestHooks). */
    private JSONObject fakeCapture;

    // Off while the app is being developed and tested, so testers can take
    // screenshots of the Play app too (agreed 29 Nov 2026; 1.11.0 turned it
    // on and 1.11.1 off again, the owner asking on 1 Dec 2026 to wait until
    // testing is done). Set it back to true in the build for the Production
    // release (docs/PLAY_SUBMISSION.md, section 8).
    private static final boolean BLOCK_SCREEN_CAPTURE = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Balances and statements stay out of screenshots, screen recordings
        // and the recent-apps preview (audit M11), once BLOCK_SCREEN_CAPTURE
        // is on again. Set before the WebView is created so no frame is shown
        // without it. Debug builds leave screen capture on, so test and store
        // screenshots can still be taken there.
        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (BLOCK_SCREEN_CAPTURE && !debuggable) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
        // A statement opened in Wall-ette from another app: off the intent
        // before the bridge starts, so Capacitor doesn't read it as a link.
        IncomingStatement statement = IncomingStatement.from(getIntent());
        // The app's own plugin: payments from notifications, Share to
        // Wall-ette and opened statements. Registered before the bridge
        // starts in super.onCreate.
        registerPlugin(PaymentAlertsPlugin.class);
        super.onCreate(savedInstanceState);

        // Edge to edge on every Android version, as Android 15+ is anyway:
        // transparent bars over the page, which paints the theme colour
        // behind them. Capacitor's SystemBars keeps the page clear of the bars
        // (index.html), and the page sets the icon colour (utils/theme.ts).
        // After super.onCreate, so the window has the app theme by then.
        EdgeToEdge.enable(
            this,
            SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
            SystemBarStyle.light(Color.TRANSPARENT, DARK_SCRIM)
        );

        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                return recoverFromRendererLoss(view, detail.didCrash());
            }
        });

        if (statement != null) statement.copy(this);
        takeShare(getIntent());
        // Tells people when an update is out, even while the app is closed (from 1.10.0).
        UpdateCheckJob.schedule(this);
        takeTestHooks(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        IncomingStatement statement = IncomingStatement.from(intent);
        super.onNewIntent(intent);
        if (statement != null) statement.copy(this);
        takeShare(intent);
        takeTestHooks(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        inFront = true;
        // The app shows these payments itself now.
        CaptureNotices.clear(this);
        CaptureJob.appOpened(this);
    }

    @Override
    public void onPause() {
        inFront = false;
        super.onPause();
        if (fakeCapture != null) {
            CaptureNotices.post(this, fakeCapture);
            fakeCapture = null;
        }
    }

    /**
     * Debug and test builds only: `--ei fakeUpdate <versionCode>` on
     * `adb shell am start` makes the update check answer as if Google Play
     * offered that version (-1: nothing newer; 0: ask Play again), so its
     * notification can be tried without Play (UpdateCheckJob.fake).
     * `--es fakeCapture <base64 of a result's JSON>` posts the notifications
     * a notices job would for that answer (background/capture.ts's Result)
     * once the app leaves the front, so they and their buttons can be tried
     * without a signed-in wallet.
     */
    private void takeTestHooks(Intent intent) {
        if (intent == null || (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0) return;
        if (intent.hasExtra("fakeUpdate")) UpdateCheckJob.fake(this, intent.getIntExtra("fakeUpdate", 0));
        String capture = intent.getStringExtra("fakeCapture");
        if (capture != null) {
            try {
                fakeCapture = new JSONObject(new String(Base64.decode(capture, Base64.DEFAULT), StandardCharsets.UTF_8));
            } catch (IllegalArgumentException | JSONException e) {
                // Not a result: nothing to post.
            }
            intent.removeExtra("fakeCapture");
        }
    }

    /**
     * Share to Wall-ette: text shared from another app (a bank SMS, a
     * payment app's receipt) goes to the app, which offers it as "Add this?".
     * Nothing is read unless the person shares it.
     */
    private void takeShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String type = intent.getType();
        if (type == null || !type.startsWith("text/")) return;
        PaymentAlertsPlugin.shareArrived(intent.getCharSequenceExtra(Intent.EXTRA_TEXT));
        // Taken: not again when the screen is recreated.
        intent.setAction(Intent.ACTION_MAIN);
    }

    /**
     * The WebView's renderer crashed, or Android killed it to free memory.
     * That WebView can't be used again, and unhandled, Chromium kills the
     * whole app in a way Crashlytics can't see. Report it and start this
     * screen again with a new WebView: the app opens locked, as after a
     * restart. A second loss within 30 seconds lets the app close instead,
     * so a renderer that dies on every load can't loop.
     */
    private boolean recoverFromRendererLoss(WebView view, boolean crashed) {
        FirebaseCrashlytics.getInstance().recordException(new RendererGone(crashed));
        long now = SystemClock.elapsedRealtime();
        if (lastRendererLoss >= 0 && now - lastRendererLoss < 30_000) {
            return false;
        }
        lastRendererLoss = now;
        // Out of the layout at once; Capacitor destroys it as the screen goes.
        if (view.getParent() instanceof ViewGroup) {
            ((ViewGroup) view.getParent()).removeView(view);
        }
        recreate();
        return true;
    }

    /** How Crashlytics files a lost renderer; the message says which kind. */
    static final class RendererGone extends RuntimeException {
        RendererGone(boolean crashed) {
            super(crashed ? "WebView renderer crashed" : "WebView renderer was killed to free memory");
        }
    }
}
