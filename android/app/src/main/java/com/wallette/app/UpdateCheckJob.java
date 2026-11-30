package com.wallette.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.install.model.UpdateAvailability;

/**
 * Tells people a new Wall-ette is out while the app is closed (from 1.10.0).
 * About twice a day Android runs this job, which asks Google Play whether a
 * newer version is available for this phone and, the first time it sees each
 * new version, posts "Update Wall-ette"; tapping it opens Wall-ette's page in
 * Google Play. Once nothing is newer (the update is in) the notification goes.
 * Every update is required (services/appUpdatePolicy.ts), so the app itself
 * shows "Time to update" until it's installed; this only lets people know
 * without opening it.
 *
 * Play answers only for a copy it installed: a test build or an APK gets an
 * error and nothing is posted. Nothing is sent anywhere but Play's own
 * question. Android 13+ needs the notification permission, which the app asks
 * for once (components/AppUpdates.tsx).
 */
public class UpdateCheckJob extends JobService {
    static final int JOB_ID = 7310;
    private static final long EVERY_MS = 12L * 60 * 60 * 1000;
    static final String CHANNEL = "app-updates";
    private static final String TAG = "wallette-update";
    private static final int ID = 1;
    private static final String PREFS = "wallette_updates";
    /** The versionCode the last notification was for. */
    private static final String NOTIFIED = "notified";
    /** Debug and test builds only: what to pretend Play answered (fake). */
    private static final String FAKE = "fake";

    /** Keeps the twice-a-day check scheduled (MainActivity.onCreate); an existing schedule stays. */
    static void schedule(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null || jobs.getPendingJob(JOB_ID) != null) return;
        jobs.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(context, UpdateCheckJob.class))
            .setPeriodic(EVERY_MS)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            // Kept after a restart (RECEIVE_BOOT_COMPLETED in the manifest).
            .setPersisted(true)
            .build());
    }

    /**
     * Debug and test builds: from then on the check answers as if Play offered
     * `versionCode` (above 0), or had nothing newer (-1); 0 asks Play again.
     * Set from the computer with
     * `adb shell am start -n <package>/com.wallette.app.MainActivity --ei fakeUpdate <code>`,
     * then run the job with `adb shell cmd jobscheduler run -f <package> 7310`.
     */
    static void fake(Context context, int versionCode) {
        if (!debuggable(context)) return;
        prefs(context).edit().putInt(FAKE, versionCode).remove(NOTIFIED).apply();
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        Context app = getApplicationContext();
        int fake = debuggable(app) ? prefs(app).getInt(FAKE, 0) : 0;
        if (fake != 0) {
            handle(app, fake > 0 ? UpdateAvailability.UPDATE_AVAILABLE : UpdateAvailability.UPDATE_NOT_AVAILABLE, Math.max(fake, 0));
            return false;
        }
        AppUpdateManagerFactory.create(app).getAppUpdateInfo()
            .addOnSuccessListener(info -> {
                handle(app, info.updateAvailability(), info.availableVersionCode());
                jobFinished(params, false);
            })
            // Not from Play, offline, no Play Store: nothing to say.
            .addOnFailureListener(e -> jobFinished(params, false));
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    /** What Play answered: post once for each new version, or take the notification back once nothing is newer. */
    @SuppressLint("MissingPermission") // mayNotify is checked first
    static void handle(Context context, int availability, int availableVersionCode) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (availability == UpdateAvailability.UPDATE_NOT_AVAILABLE) {
            manager.cancel(TAG, ID);
            return;
        }
        if (availability != UpdateAvailability.UPDATE_AVAILABLE) return;
        SharedPreferences prefs = prefs(context);
        if (availableVersionCode <= prefs.getInt(NOTIFIED, 0)) return;
        // Not allowed now: not counted as told, so it's posted once they are.
        if (!mayNotify(context)) return;
        ensureChannel(context);
        String text = context.getString(R.string.update_text);
        PendingIntent open = PendingIntent.getActivity(context, 0, playPage(context),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder note = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_wallette)
            .setColor(0xFF7D937A)
            .setContentTitle(context.getString(R.string.update_title))
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(open)
            .setAutoCancel(true);
        try {
            manager.notify(TAG, ID, note.build());
            prefs.edit().putInt(NOTIFIED, availableVersionCode).apply();
        } catch (SecurityException e) {
            // Permission taken away between the check and now.
        }
    }

    /** Wall-ette's page in Google Play; in a browser when the Play Store app isn't there. */
    static Intent playPage(Context context) {
        String id = context.getPackageName();
        Intent market = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + id))
            .setPackage("com.android.vending");
        if (market.resolveActivity(context.getPackageManager()) == null) {
            market = new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + id));
        }
        return market.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    /** Whether Android lets Wall-ette post notifications (permission on 13+, and not switched off). */
    static boolean mayNotify(Context context) {
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    private static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL,
            context.getString(R.string.update_channel), NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription(context.getString(R.string.update_channel_text));
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static boolean debuggable(Context context) {
        return (context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }
}
