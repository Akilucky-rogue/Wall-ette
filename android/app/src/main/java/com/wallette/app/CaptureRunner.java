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
import java.util.Collections;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Runs one job of payments from your apps while Wall-ette is closed (from
 * 1.10.0): capture.html, from the app's own files, in a hidden WebView on the
 * app's own origin (https://localhost, as Capacitor serves the app), so the
 * page shares the signed-in session and the phone's storage with the app. The
 * page (background/capture.ts) does what the open app does and answers
 * through the WalletteCapture bridge. One job at a time; one that hasn't
 * answered in 45 seconds counts as failed. Main thread only.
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

    private CaptureRunner() {}

    /** Starts `job` with the kept `notices` (JSON); false while another job is still running. */
    @MainThread
    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    static boolean run(Context context, JSONObject job, String notices, Done done) {
        if (current != null) return false;
        Context app = context.getApplicationContext();
        WebView web = new WebView(app);
        Run run = new Run(web, done);
        current = run;

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        // localStorage: "Add this?" and "Ask me first" live there, as in the app.
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(job.toString(), notices, run), "WalletteCapture");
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
        return true;
    }

    /** Stops the running job without an answer (the system stopped its job). */
    @MainThread
    static void cancel() {
        if (current != null) current.end(null, false);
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

    /** One running job: its WebView, its timer and who to tell. */
    private static final class Run {
        final WebView web;
        final Done done;
        final Handler main = new Handler(Looper.getMainLooper());
        final Runnable timeout = () -> end(null, true);
        private boolean over = false;

        Run(WebView web, Done done) {
            this.web = web;
            this.done = done;
        }

        @MainThread
        void end(@Nullable JSONObject result, boolean tell) {
            if (over) return;
            over = true;
            main.removeCallbacks(timeout);
            web.stopLoading();
            web.removeJavascriptInterface("WalletteCapture");
            web.destroy();
            if (current == this) current = null;
            if (tell) done.done(result);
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
