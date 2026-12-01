package com.wallette.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.annotation.MainThread;
import androidx.annotation.Nullable;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.Collections;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Runs one job of payments from your apps while Wall-ette is closed (from
 * 1.10.0): capture.html, from the app's own files, in a hidden WebView on the
 * app's own origin (https://localhost, as Capacitor serves the app), so the
 * page shares the signed-in session and the phone's storage with the app. The
 * page (background/capture.ts) does what the open app does and answers
 * through the WalletteCapture bridge. One job at a time: one that arrives
 * while another runs waits for it (an Undo tapped while a payment is being
 * added runs right after). One that hasn't answered in 45 seconds counts as
 * failed. Main thread only.
 */
final class CaptureRunner {
    interface Done {
        /** The page's answer, or null when it failed or ran out of time. */
        void done(@Nullable JSONObject result);
    }

    private static final String HOST = "localhost";
    private static final String PAGE = "https://" + HOST + "/capture.html";
    private static final long TIMEOUT_MS = 45_000;

    @Nullable private static Run current;
    /** Jobs that came while one was running, in order. */
    private static final ArrayDeque<Run> waiting = new ArrayDeque<>();

    private CaptureRunner() {}

    /** Runs `job` with the kept `notices` (JSON), now or after the jobs before it; `done` hears the answer. */
    @MainThread
    static Run run(Context context, JSONObject job, String notices, Done done) {
        Run run = new Run(context.getApplicationContext(), job.toString(), notices, done);
        if (current == null) start(run);
        else waiting.add(run);
        return run;
    }

    /** The system stopped that job: it ends, or never starts, without an answer. */
    @MainThread
    static void cancel(Run run) {
        if (waiting.remove(run)) return;
        run.end(null, false);
    }

    @MainThread
    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private static void start(Run run) {
        Context app = run.app;
        WebView web = new WebView(app);
        run.web = web;
        current = run;

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        // localStorage: "Add this?" and "Ask me first" live there, as in the app.
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(run.job, run.notices, run), "WalletteCapture");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!"https".equals(url.getScheme()) || !HOST.equals(url.getHost())) return null;
                return asset(app, url.getPath());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // The page never goes anywhere else.
                return true;
            }
        });
        run.main.postDelayed(run.timeout, TIMEOUT_MS);
        web.loadUrl(PAGE);
    }

    /** The app's own file at `path`, from assets/public as Capacitor serves them, or a 404. */
    private static WebResourceResponse asset(Context context, @Nullable String path) {
        String p = path == null || path.isEmpty() || "/".equals(path) ? "/capture.html" : path;
        if (p.contains("..")) return notFound();
        try {
            return new WebResourceResponse(mimeOf(p), "UTF-8", context.getAssets().open("public" + p));
        } catch (IOException e) {
            return notFound();
        }
    }

    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    /** Module scripts need a JavaScript type, or the WebView refuses them. */
    private static String mimeOf(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    /** One job: what it is, its WebView and timer once it runs, and who to tell. */
    static final class Run {
        final Context app;
        final String job;
        final String notices;
        final Done done;
        final Handler main = new Handler(Looper.getMainLooper());
        final Runnable timeout = () -> end(null, true);
        @Nullable WebView web;
        private boolean over = false;

        Run(Context app, String job, String notices, Done done) {
            this.app = app;
            this.job = job;
            this.notices = notices;
            this.done = done;
        }

        @MainThread
        void end(@Nullable JSONObject result, boolean tell) {
            if (over) return;
            over = true;
            main.removeCallbacks(timeout);
            if (web != null) {
                web.stopLoading();
                web.removeJavascriptInterface("WalletteCapture");
                web.destroy();
            }
            if (current == this) current = null;
            if (tell) done.done(result);
            // The next one waiting, unless the answer started one already.
            if (current == null && !waiting.isEmpty()) start(waiting.poll());
        }
    }

    /** What the page sees as window.WalletteCapture. Called on the WebView's own thread. */
    private static final class Bridge {
        private final String job;
        private final String notices;
        private final Run run;

        Bridge(String job, String notices, Run run) {
            this.job = job;
            this.notices = notices;
            this.run = run;
        }

        @JavascriptInterface
        public String job() {
            return job;
        }

        @JavascriptInterface
        public String notices() {
            return notices;
        }

        @JavascriptInterface
        public void done(String result) {
            JSONObject answer;
            try {
                answer = new JSONObject(result);
            } catch (JSONException e) {
                answer = null;
            }
            final JSONObject r = answer;
            run.main.post(() -> run.end(r, true));
        }
    }
}
