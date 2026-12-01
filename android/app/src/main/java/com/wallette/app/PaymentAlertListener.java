package com.wallette.app;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.Bundle;
import android.provider.Telephony;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Payments from payment and bank apps' notifications (from 1.6.0).
 *
 * Once the person allows notification access, Android hands this listener
 * every notification, whether Wall-ette is open or not. It keeps only those
 * from the apps in PACKAGES that show an amount, and only while the person
 * has "Payments from your apps" on; every other notification is dropped at
 * once, unread. It never reads a messaging app. What it keeps (the app,
 * title, text and times) waits in PaymentAlertStore, on the phone, until
 * Wall-ette reads it: straight away in the background when the app isn't in
 * front (CaptureJob, from 1.10.0), else the open app does;
 * services/paymentAlerts.ts turns it into a payment and the notice is
 * deleted.
 *
 * Android 12+ lets the person choose which kinds of notification a listener
 * gets; the manifest asks for alerting and silent ones, not conversations.
 *
 * From 1.11.0 the person can add their bank's own app when it isn't listed
 * (PaymentAlertStore.addApp): while "Add your bank's app" is open, a
 * notification from an app not listed is looked at for a rupee amount, and
 * only that app's package and name are kept, never the text. An added
 * app's notifications are then kept like a listed app's, marked "added".
 * Never a messaging app, even added (NEVER, the phone's default SMS app,
 * apps Android files as social, any notification written as a
 * conversation, a message or an email).
 */
public class PaymentAlertListener extends NotificationListenerService {

    /** Must match PAYMENT_APPS in services/paymentAlerts.ts (scripts/check-payment-alerts.mjs checks). */
    static final Set<String> PACKAGES = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
        "com.google.android.apps.nbu.paisa.user", // Google Pay
        "com.phonepe.app",                        // PhonePe
        "net.one97.paytm",                        // Paytm
        "in.org.npci.upiapp",                     // BHIM
        "com.snapwork.hdfc",                      // HDFC Bank
        "com.sbi.lotusintouch",                   // YONO SBI
        "com.csam.icici.bank.imobile",            // ICICI iMobile
        "com.axis.mobile",                        // Axis Mobile
        "com.kotak.bank.mobile",                  // Kotak Bank
        "com.msf.kbank.mobile",                   // Kotak Bank (old app)
        "com.idfcfirstbank.optimus",              // IDFC FIRST Bank
        "com.infrasoft.uboi",                     // Union Bank Vyom
        "com.saraswatbank.retailbanking",         // Saraswat Bank GOMO NxT
        "com.saraswat.mobilebankingv2",           // Saraswat Bank (old app)
        "com.equitas.elevate",                    // Equitas
        // From 1.10.0:
        "com.dreamplug.androidapp",               // CRED
        "com.naviapp",                            // Navi
        "com.mobikwik_new",                       // MobiKwik
        "money.super.payments",                   // super.money
        "com.bankofbaroda.mconnect",              // Bank of Baroda bob World
        "com.bankofbaroda.upi",                   // Bank of Baroda bob e Pay
        "com.Version1",                           // PNB ONE
        "com.mgs.pnbupi",                         // BHIM PNB
        "com.canarabank.mobility",                // Canara ai1
        "com.canarabhim.upiapp.mobility",         // Canara ai1Pe UPI
        "com.boi.ua.android",                     // BOI Mobile
        "com.indusind.indie",                     // IndusInd Bank
        "in.irisbyyes.app",                       // IRIS by YES BANK
        "com.fedmobile",                          // Federal Bank FedMobile
        "com.ausmallfinancebank.amb"              // AU 0101
    )));

    /**
     * Apps never read, even when added: messaging, chat and email apps.
     * Must match NEVER_READ in services/paymentAlerts.ts (scripts/check-payment-alerts.mjs checks).
     */
    static final Set<String> NEVER = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
        "com.google.android.apps.messaging", "com.samsung.android.messaging", "com.android.mms", "com.android.messaging",
        "com.oneplus.mms", "com.motorola.messaging", "com.sonyericsson.conversations", "com.htc.sense.mms", "com.asus.message",
        "com.coloros.mms", "com.oplus.mms", "com.vivo.mms", "com.miui.smsextra", "com.truecaller", "com.microsoft.android.smsorganizer",
        "com.textra", "com.p1.chompsms", "xyz.klinker.messenger", "com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger",
        "org.thoughtcrime.securesms", "com.facebook.orca", "com.facebook.mlite", "com.instagram.android", "com.snapchat.android",
        "com.discord", "com.Slack", "com.microsoft.teams", "com.skype.raider", "jp.naver.line.android", "com.viber.voip",
        "com.google.android.gm", "com.microsoft.office.outlook", "com.yahoo.mobile.client.android.mail", "com.google.android.apps.dynamite",
        "com.google.android.apps.tachyon", "com.imo.android.imoim", "com.zoho.mail", "ch.protonmail.android", "com.android.email",
        "com.samsung.android.email.provider", "com.google.android.dialer", "com.samsung.android.dialer", "com.android.dialer"
    )));

    /** The listener while Android has it connected, for "Add your bank's app" to look at what's showing. */
    private static volatile PaymentAlertListener connected;

    /** An amount in rupees: only notifications that show one are kept. */
    private static final Pattern AMOUNT = Pattern.compile("(?:₹|\\b(?:rs\\.?|inr))\\s*:?\\s*[0-9]", Pattern.CASE_INSENSITIVE);
    /** One-time passwords are never kept, even from these apps. */
    private static final Pattern OTP = Pattern.compile("\\bOTP\\b|one[- ]time password|verification code", Pattern.CASE_INSENSITIVE);
    private static final int MAX_TEXT = 1000;

    /**
     * Debug builds only: a notification posted from the computer with
     * `adb shell cmd notification post <tag> <text>` and a tag of
     * "wallette-test:<package>" is read as if that app had posted it, so the
     * reader can be tried on an emulator without a payment app.
     */
    private static final String TEST_TAG = "wallette-test:";

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        keep(sbn);
    }

    @Override
    public void onListenerConnected() {
        connected = this;
        PaymentAlertStore.markConnected(this, true);
        // Payments that arrived while the listener was cut off and still show.
        try {
            StatusBarNotification[] active = getActiveNotifications();
            if (active != null) for (StatusBarNotification sbn : active) keep(sbn);
        } catch (RuntimeException e) {
            // The system can refuse while it's still connecting; the next
            // payment arrives as usual.
        }
    }

    @Override
    public void onListenerDisconnected() {
        if (connected == this) connected = null;
        PaymentAlertStore.markConnected(this, false);
        // Ask Android to connect it again (a battery saver may have cut it off).
        requestRebind(new ComponentName(this, PaymentAlertListener.class));
    }

    private void keep(StatusBarNotification sbn) {
        if (sbn == null || !PaymentAlertStore.isOn(this)) return;
        String pkg = sbn.getPackageName();
        // Debug builds: "wallette-test:<package>" or "wallette-test:<package>|<name>".
        String testName = null;
        if (isDebuggable() && "com.android.shell".equals(pkg) && sbn.getTag() != null && sbn.getTag().startsWith(TEST_TAG)) {
            String rest = sbn.getTag().substring(TEST_TAG.length());
            int bar = rest.indexOf('|');
            pkg = bar < 0 ? rest : rest.substring(0, bar);
            if (bar >= 0) testName = rest.substring(bar + 1);
        }
        if (pkg == null) return;
        Notification n = sbn.getNotification();
        if (n == null || sbn.isOngoing() || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        boolean added = false;
        if (!PACKAGES.contains(pkg)) {
            added = PaymentAlertStore.isAdded(this, pkg);
            // Any other app's notification is dropped here, unless "Add your bank's app" is open.
            if (!added && !PaymentAlertStore.watching(this)) return;
            if (neverRead(this, pkg, n)) return;
            if (!added) {
                maybeFound(pkg, n, testName);
                return;
            }
        }
        if (sbn.getPostTime() < PaymentAlertStore.since(this)) return;

        Bundle extras = n.extras;
        if (extras == null) return;
        String title = text(extras.getCharSequence(Notification.EXTRA_TITLE));
        String body = text(extras.getCharSequence(Notification.EXTRA_TEXT));
        String big = text(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
        String all = title + "\n" + body + "\n" + big;
        if (!AMOUNT.matcher(all).find() || OTP.matcher(all).find()) return;

        long when = n.when > 0 ? n.when : sbn.getPostTime();
        try {
            JSONObject notice = new JSONObject();
            notice.put("id", sbn.getKey() + "|" + when);
            notice.put("pkg", pkg);
            notice.put("key", sbn.getKey());
            notice.put("when", when);
            notice.put("posted", sbn.getPostTime());
            if (!title.isEmpty()) notice.put("title", title);
            if (!body.isEmpty()) notice.put("text", body);
            if (!big.isEmpty() && !big.equals(body)) notice.put("big", big);
            if (added) notice.put("added", true);
            if (PaymentAlertStore.add(this, notice)) {
                PaymentAlertsPlugin.noticeArrived();
                // The app isn't in front: the phone adds it now (from 1.10.0).
                if (!MainActivity.inFront) CaptureJob.readNoticesSoon(this);
            }
        } catch (JSONException e) {
            // Not kept; nothing else to do.
        }
    }

    /**
     * An app not listed whose notification shows a rupee amount, while "Add
     * your bank's app" is open: its package and name are kept, never the text.
     */
    private void maybeFound(String pkg, Notification n, String testName) {
        Bundle extras = n.extras;
        if (extras == null) return;
        String all = text(extras.getCharSequence(Notification.EXTRA_TITLE)) + "\n"
            + text(extras.getCharSequence(Notification.EXTRA_TEXT)) + "\n"
            + text(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
        if (!AMOUNT.matcher(all).find() || OTP.matcher(all).find()) return;
        if (PaymentAlertStore.found(this, pkg, testName != null ? testName : labelOf(this, pkg, n))) PaymentAlertsPlugin.appsChanged();
    }

    /** Looks at the notifications showing now: for "Add your bank's app", and for one just added. */
    static void lookAgain() {
        PaymentAlertListener l = connected;
        if (l == null) return;
        try {
            StatusBarNotification[] active = l.getActiveNotifications();
            if (active != null) for (StatusBarNotification sbn : active) l.keep(sbn);
        } catch (RuntimeException e) {
            // Not connected after all; new notifications still arrive.
        }
    }

    /**
     * Never read, even when added: a messaging, chat or email app (NEVER),
     * the phone's default SMS app, an app Android files as social, and any
     * notification written as a conversation, a message, an email or a call.
     */
    static boolean neverRead(Context context, String pkg, Notification n) {
        if (NEVER.contains(pkg)) return true;
        try {
            if (pkg.equals(Telephony.Sms.getDefaultSmsPackage(context))) return true;
        } catch (RuntimeException ignored) {
            // No telephony on this device.
        }
        String category = n.category;
        if (Notification.CATEGORY_MESSAGE.equals(category) || Notification.CATEGORY_EMAIL.equals(category)
            || Notification.CATEGORY_CALL.equals(category) || Notification.CATEGORY_SOCIAL.equals(category)) return true;
        Bundle extras = n.extras;
        if (extras != null && (extras.containsKey(Notification.EXTRA_MESSAGES) || extras.containsKey("android.messagingUser")
            || extras.containsKey("android.isGroupConversation"))) return true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && n.getShortcutId() != null) return true;
        ApplicationInfo info = appInfo(n);
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && info != null && info.category == ApplicationInfo.CATEGORY_SOCIAL;
    }

    @SuppressWarnings("deprecation")
    private static ApplicationInfo appInfo(Notification n) {
        try {
            Object info = n.extras == null ? null : n.extras.getParcelable("android.appInfo");
            return info instanceof ApplicationInfo ? (ApplicationInfo) info : null;
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** An app's name, from the notification it posted (no list of installed apps needed). */
    private static String labelOf(Context context, String pkg, Notification n) {
        ApplicationInfo info = appInfo(n);
        if (info != null && pkg.equals(info.packageName)) {
            try {
                CharSequence label = info.loadLabel(context.getPackageManager());
                if (label != null && label.length() > 0) return label.toString();
            } catch (RuntimeException ignored) {
                // Its resources can't be read: the package name instead.
            }
        }
        return pkg;
    }

    private boolean isDebuggable() {
        return (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    private static String text(CharSequence s) {
        if (s == null) return "";
        String t = s.toString().trim();
        return t.length() > MAX_TEXT ? t.substring(0, MAX_TEXT) : t;
    }
}
