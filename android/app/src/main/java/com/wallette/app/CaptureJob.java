package com.wallette.app;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.util.Log;
import androidx.annotation.Nullable;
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

    /** A notices job is running; a payment kept meanwhile is read by the next one. */
    private static boolean readingNotices = false;

    /** A payment notification was kept while the app isn't in front: read it in a moment. */
    static void readNotices(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null || readingNotices || jobs.getPendingJob(NOTICES_JOB) != null) return;
        PersistableBundle extras = new PersistableBundle();
        extras.putString(KIND, "notices");
        jobs.schedule(new JobInfo.Builder(NOTICES_JOB, new ComponentName(context, CaptureJob.class))
            .setExtras(extras)
            // An app often posts a payment twice in a row: one run reads both.
            .setMinimumLatency(3_000)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
            .build());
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
        jobs.schedule(new JobInfo.Builder(id, new ComponentName(context, CaptureJob.class))
            .setExtras(extras)
            .setRequiredNetworkType("skip".equals(kind) ? JobInfo.NETWORK_TYPE_NONE : JobInfo.NETWORK_TYPE_ANY)
            .setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
            .build());
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        PersistableBundle extras = params.getExtras();
        String kind = extras.getString(KIND, "notices");
        boolean notices = "notices".equals(kind);
        if (notices && (MainActivity.inFront || !PaymentAlertStore.isOn(this))) return false;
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
        if (!CaptureRunner.run(this, job, pending.toString(), result -> finished(params, kind, result))) {
            // Another job is running: this one tries again shortly, so an
            // Undo or an Add tapped meanwhile isn't lost.
            if (notices) readingNotices = false;
            new Handler(Looper.getMainLooper()).post(() -> jobFinished(params, true));
        }
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        CaptureRunner.cancel();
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
            // Offline or not confirmed: again later. Signed out or no plan: they wait for the app.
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

    private static JSONArray array(@Nullable String[] values) {
        JSONArray a = new JSONArray();
        if (values != null) for (String v : values) a.put(v);
        return a;
    }
}
