package com.wallette.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.app.NotificationManagerCompat;

/**
 * The buttons on payments-from-your-apps notifications (from 1.10.0): Undo,
 * Add and Not a payment. The notification goes at once and CaptureJob does
 * the rest, when there's a connection for the ones that write.
 */
public class CaptureActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        String kind = CaptureNotices.ACTION_UNDO.equals(action) ? "undo"
            : CaptureNotices.ACTION_ADD.equals(action) ? "add"
            : CaptureNotices.ACTION_SKIP.equals(action) ? "skip"
            : null;
        String[] ids = intent.getStringArrayExtra(CaptureNotices.EXTRA_IDS);
        if (kind == null || ids == null || ids.length == 0) return;
        String[] dates = intent.getStringArrayExtra(CaptureNotices.EXTRA_DATES);
        NotificationManagerCompat.from(context).cancel(
            intent.getStringExtra(CaptureNotices.EXTRA_TAG), intent.getIntExtra(CaptureNotices.EXTRA_ID, 0));
        CaptureJob.runAction(context, kind, ids, dates == null ? new String[0] : dates);
    }
}
