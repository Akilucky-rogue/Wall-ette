package com.wallette.app;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.util.Log;
import androidx.annotation.Nullable;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Payments from your apps while Wall-ette is closed (from 1.10.0). A notices
 * job reads the payments PaymentAlertListener kept, through CaptureRunner (the
 * same reading, duplicate checks and categories as the open app), then
 * forgets them on the phone and posts what happened (CaptureNotices). Action
 * jobs run the notifications' buttons: Undo, Add and Not a payment. Jobs wait
 * for a connection and try again later when one fails. While the app is in
 * front it reads payments itself (components/PaymentIntake.tsx), so a notices
 * job does nothing then.
 */
public class CaptureJob extends JobService {
    static final int NOTICES_JOB = 7320;
    /** Action jobs take ids from here up to 999 more. */
    private static final int ACTION_JOBS = 7400;
    private static final String KIND = "kind";
    private static final String IDS = "ids";
    private static final String DATES = "dates";
    private static final String LOG_TAG = "WalletteCapture";
    private static final String PREFS = "wallette_capture";
    private static final String WAIT_FOR_APP = "waitForApp";

    /** A notices job is running; a payment kept meanwhile is read by the next one. */
    private static boolean readingNotices = false;
    /** A notices job will be asked for in a moment (readNoticesSoon). */
    private static boolean noticesSoon = false;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    /** The page runs of the jobs started and not yet answered, by job id (main thread). */
    private static final Map<Integer, CaptureRunner.Run> RUNS = new HashMap<>();

    /** A payment notification was kept while the app isn't in front: read it in a moment. */
    static void readNoticesSoon(Context context) {
        if (noticesSoon) return;
        noticesSoon = true;
        Context app = context.getApplicationContext();
        // An app often posts a payment twice in a row: one run reads both.
        MAIN.postDelayed(() -> {
            noticesSoon = false;
            if (!MainActivity.inFront) readNotices(app);
        }, 2_000);
    }

    /** Reads the payments kept so far, as soon as there's a connection. */
    static void readNotices(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null || readingNotices || waitForApp(context) || jobs.getPendingJob(NOTICES_JOB) != null) return;
        PersistableBundle extras = new PersistableBundle();
        extras.putString(KIND, "notices");
        jobs.schedule(now(new JobInfo.Builder(NOTICES_JOB, new ComponentName(context, CaptureJob.class))
            .setExtras(extras)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL))
            .build());
    }

    /**
     * Expedited from Android 12: a payment just came in or a button was just
     * tapped, so it runs at once. A regular job from an app in the background
     * can wait many minutes for Android to batch it (seen on the emulator).
     */
    private static JobInfo.Builder now(JobInfo.Builder job) {
        return Build.VERSION.SDK_INT >= 31 ? job.setExpedited(true) : job;
    }

    /** A notification's button: `undo` or `add` (they write, so they wait for a connection) or `skip`. */
    static void runAction(Context context, String kind, String[] ids, String[] dates) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null || ids.length == 0) return;
        PersistableBundle extras = new PersistableBundle();
        extras.putString(KIND, kind);
        extras.putStringArray(IDS, ids);
        extras.putStringArray(DATES, dates);
        int id = ACTION_JOBS + Math.floorMod((kind + ":" + String.join(",", ids)).hashCode(), 1000);
        jobs.schedule(now(new JobInfo.Builder(id, new ComponentName(context, CaptureJob.class))
            .setExtras(extras)
            .setRequiredNetworkType("skip".equals(kind) ? JobInfo.NETWORK_TYPE_NONE : JobInfo.NETWORK_TYPE_ANY)
            .setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL))
            .build());
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        PersistableBundle extras = params.getExtras();
        String kind = extras.getString(KIND, "notices");
        boolean notices = "notices".equals(kind);
        if (notices && (MainActivity.inFront || !PaymentAlertStore.isOn(this) || waitForApp(this))) return false;
        JSONArray pending = notices ? PaymentAlertStore.pending(this) : new JSONArray();
        if (notices && pending.length() == 0) return false;

        JSONObject job = new JSONObject();
        try {
            job.put("kind", kind);
            if (!notices) {
                job.put("ids", array(extras.getStringArray(IDS)));
                job.put("dates", array(extras.getStringArray(DATES)));
            }
        } catch (JSONException e) {
            return false;
        }
        if (notices) readingNotices = true;
        // Runs now, or right after a job already running (CaptureRunner).
        int jobId = params.getJobId();
        RUNS.put(jobId, CaptureRunner.run(this, job, pending.toString(), result -> {
            RUNS.remove(jobId);
            finished(params, kind, result);
        }));
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        CaptureRunner.Run run = RUNS.remove(params.getJobId());
        if (run != null) CaptureRunner.cancel(run);
        if ("notices".equals(params.getExtras().getString(KIND))) readingNotices = false;
        return true;
    }

    private void finished(JobParameters params, String kind, @Nullable JSONObject result) {
        boolean notices = "notices".equals(kind);
        if (notices) readingNotices = false;
        String status = result == null ? "retry" : result.optString("status", "retry");
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            // Debug and test builds: what the page answered (adb logcat -s WalletteCapture).
            String error = result == null ? "no answer" : result.optString("error");
            Log.i(LOG_TAG, kind + ": " + status + (error.isEmpty() ? "" : " (" + error + ")"));
        }
        if (!"ok".equals(status)) {
            // Offline or not confirmed: again later. Signed out or no plan: they
            // wait for the app, and the phone stops trying until it's opened.
            if (notices && ("signed-out".equals(status) || "paused".equals(status))) setWaitForApp(this, true);
            jobFinished(params, "retry".equals(status));
            return;
        }
        if (notices) {
            JSONArray read = result.optJSONArray("read");
            if (read != null && read.length() > 0) PaymentAlertStore.acknowledge(this, read);
            CaptureNotices.post(this, result);
        }
        jobFinished(params, false);
        // Kept while this one ran.
        if (notices && !MainActivity.inFront && PaymentAlertStore.pendingCount(this) > 0) readNotices(this);
    }

    /** The app came to the front: it reads the payments itself, and the phone may try again after. */
    static void appOpened(Context context) {
        if (waitForApp(context)) setWaitForApp(context, false);
    }

    /** Signed out or without a plan last time: payments wait for the app until it's opened. */
    private static boolean waitForApp(Context context) {
        return prefs(context).getBoolean(WAIT_FOR_APP, false);
    }

    private static void setWaitForApp(Context context, boolean wait) {
        prefs(context).edit().putBoolean(WAIT_FOR_APP, wait).apply();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static JSONArray array(@Nullable String[] values) {
        JSONArray a = new JSONArray();
        if (values != null) for (String v : values) a.put(v);
        return a;
    }
}
