package com.wallette.app;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The phone's notifications for payments from your apps while Wall-ette is
 * closed (from 1.10.0): "Added" with Undo for those added, and "Add this?"
 * with Add and Not a payment for each one to check. The words come from the
 * page (services/captureText.ts). On a locked screen they say only that
 * there's a payment. Opening the app clears them: it shows the same payments
 * itself.
 */
final class CaptureNotices {
    private static final String ADDED_CHANNEL = "payments-added";
    private static final String CHECK_CHANNEL = "payments-to-check";
    private static final String ADDED_TAG = "wallette-added";
    private static final String CHECK_TAG = "wallette-check";

    static final String ACTION_UNDO = "com.wallette.app.CAPTURE_UNDO";
    static final String ACTION_ADD = "com.wallette.app.CAPTURE_ADD";
    static final String ACTION_SKIP = "com.wallette.app.CAPTURE_SKIP";
    static final String EXTRA_IDS = "ids";
    static final String EXTRA_DATES = "dates";
    static final String EXTRA_TAG = "tag";
    static final String EXTRA_ID = "notification";

    private CaptureNotices() {}

    /** Posts what a notices job did (background/capture.ts's Result). */
    static void post(Context context, JSONObject result) {
        if (!UpdateCheckJob.mayNotify(context)) return;
        ensureChannels(context);
        JSONObject added = result.optJSONObject("added");
        if (added != null) postAdded(context, added);
        JSONArray check = result.optJSONArray("check");
        if (check != null) {
            for (int i = 0; i < check.length(); i++) {
                JSONObject c = check.optJSONObject(i);
                if (c != null) postCheck(context, c);
            }
        }
    }

    /** The app came to the front: it shows these payments itself. */
    static void clear(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        try {
            for (StatusBarNotification n : manager.getActiveNotifications()) {
                if (ADDED_TAG.equals(n.getTag()) || CHECK_TAG.equals(n.getTag())) manager.cancel(n.getTag(), n.getId());
            }
        } catch (RuntimeException e) {
            // Nothing to clear.
        }
    }

    private static void postAdded(Context context, JSONObject added) {
        String[] ids = strings(added.optJSONArray("ids"));
        String[] dates = strings(added.optJSONArray("dates"));
        if (ids.length == 0) return;
        int id = ids[0].hashCode();
        NotificationCompat.Builder note = base(context, ADDED_CHANNEL, added.optString("title"), added.optString("text"))
            .addAction(0, context.getString(R.string.capture_undo), button(context, ACTION_UNDO, ids, dates, ADDED_TAG, id));
        notify(context, ADDED_TAG, id, note);
    }

    private static void postCheck(Context context, JSONObject check) {
        String entry = check.optString("id");
        if (entry.isEmpty()) return;
        String[] ids = {entry};
        String[] dates = {check.optString("date")};
        int id = entry.hashCode();
        NotificationCompat.Builder note = base(context, CHECK_CHANNEL, check.optString("title"), check.optString("text"))
            .addAction(0, context.getString(R.string.capture_add), button(context, ACTION_ADD, ids, dates, CHECK_TAG, id))
            .addAction(0, context.getString(R.string.capture_skip), button(context, ACTION_SKIP, ids, dates, CHECK_TAG, id));
        notify(context, CHECK_TAG, id, note);
    }

    private static NotificationCompat.Builder base(Context context, String channel, String title, String text) {
        // What a locked screen shows instead: no amount, no payee.
        Notification locked = new NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_stat_wallette)
            .setColor(0xFF7D937A)
            .setContentTitle(context.getString(R.string.capture_locked))
            .build();
        return new NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_stat_wallette)
            .setColor(0xFF7D937A)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(openApp(context))
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(locked);
    }

    private static PendingIntent openApp(Context context) {
        Intent open = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (open == null) open = new Intent(context, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent button(Context context, String action, String[] ids, String[] dates, String tag, int id) {
        Intent intent = new Intent(context, CaptureActionReceiver.class)
            .setAction(action)
            .putExtra(EXTRA_IDS, ids)
            .putExtra(EXTRA_DATES, dates)
            .putExtra(EXTRA_TAG, tag)
            .putExtra(EXTRA_ID, id);
        // One request code per notification and button, so each keeps its own ids.
        int request = 31 * id + action.hashCode();
        return PendingIntent.getBroadcast(context, request, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // post() checked UpdateCheckJob.mayNotify first.
    @SuppressLint("MissingPermission")
    private static void notify(Context context, String tag, int id, NotificationCompat.Builder note) {
        try {
            NotificationManagerCompat.from(context).notify(tag, id, note.build());
        } catch (SecurityException e) {
            // Permission taken away just now.
        }
    }

    private static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel added = new NotificationChannel(ADDED_CHANNEL,
            context.getString(R.string.capture_added_channel), NotificationManager.IMPORTANCE_LOW);
        added.setDescription(context.getString(R.string.capture_added_channel_text));
        added.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        NotificationChannel check = new NotificationChannel(CHECK_CHANNEL,
            context.getString(R.string.capture_check_channel), NotificationManager.IMPORTANCE_DEFAULT);
        check.setDescription(context.getString(R.string.capture_check_channel_text));
        check.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(added);
        manager.createNotificationChannel(check);
    }

    private static String[] strings(JSONArray a) {
        if (a == null) return new String[0];
        String[] out = new String[a.length()];
        for (int i = 0; i < a.length(); i++) out[i] = a.optString(i);
        return out;
    }
}
