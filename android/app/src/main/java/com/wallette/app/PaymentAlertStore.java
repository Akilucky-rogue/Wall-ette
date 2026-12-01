package com.wallette.app;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.Iterator;

/**
 * Where PaymentAlertListener keeps payment notifications until Wall-ette
 * reads them: this app's private storage on the phone, never backed up
 * (AndroidManifest.xml allowBackup="false"). Each notice is deleted once the
 * app has read it (acknowledge); its id is remembered for a week so the same
 * notification, still showing when the listener reconnects, isn't read twice.
 * The listener and the plugin call in from different threads, so every
 * change happens under one lock.
 */
final class PaymentAlertStore {
    private static final String PREFS = "wallette_payment_alerts";
    private static final String ON = "on";
    private static final String SINCE = "since";
    private static final String PENDING = "pending";
    private static final String SEEN = "seen";
    private static final String CONNECTED = "connected";
    private static final String DISCONNECTED = "disconnected";
    /** Bank apps the person added (from 1.11.0): [{pkg, name, at}]. */
    private static final String ADDED = "added";
    /** While "Add your bank's app" is open: until when (ms), and the apps found [{pkg, name, at}]. */
    private static final String WATCH_UNTIL = "watchUntil";
    private static final String FOUND = "found";

    /** Bank apps a person can add. */
    static final int MAX_ADDED = 10;
    /** How long "Add your bank's app" looks at new notifications without being asked again. */
    static final long WATCH_MS = 10L * 60 * 1000;

    /** At most this many unread notices; the oldest go first. */
    static final int MAX_PENDING = 300;
    private static final long WEEK_MS = 7L * 24 * 60 * 60 * 1000;
    private static final Object LOCK = new Object();

    private PaymentAlertStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Whether the person has the feature on, and since when (ms; 0 when off). */
    static boolean isOn(Context context) {
        return prefs(context).getBoolean(ON, false);
    }

    static long since(Context context) {
        return prefs(context).getLong(SINCE, 0);
    }

    /** Turning it off forgets every unread notice. */
    static void setOn(Context context, boolean on) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(context);
            if (on == p.getBoolean(ON, false)) return;
            SharedPreferences.Editor e = p.edit().putBoolean(ON, on);
            if (on) e.putLong(SINCE, System.currentTimeMillis());
            else e.remove(SINCE).remove(PENDING).remove(SEEN);
            e.apply();
        }
    }

    static void markConnected(Context context, boolean connected) {
        prefs(context).edit().putLong(connected ? CONNECTED : DISCONNECTED, System.currentTimeMillis()).apply();
    }

    static long connectedAt(Context context) {
        return prefs(context).getLong(CONNECTED, 0);
    }

    static long disconnectedAt(Context context) {
        return prefs(context).getLong(DISCONNECTED, 0);
    }

    private static JSONArray array(SharedPreferences p, String key) {
        try {
            return new JSONArray(p.getString(key, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static JSONObject object(SharedPreferences p, String key) {
        try {
            return new JSONObject(p.getString(key, "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    /**
     * Keeps one notice. An update of a notice not read yet replaces it; one
     * the app has already read is ignored. Returns whether it was kept.
     */
    static boolean add(Context context, JSONObject notice) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(context);
            if (!p.getBoolean(ON, false)) return false;
            String id = notice.optString("id");
            if (id.isEmpty() || object(p, SEEN).has(id)) return false;
            JSONArray pending = array(p, PENDING);
            JSONArray next = new JSONArray();
            for (int i = 0; i < pending.length(); i++) {
                JSONObject n = pending.optJSONObject(i);
                if (n != null && !id.equals(n.optString("id"))) next.put(n);
            }
            next.put(notice);
            while (next.length() > MAX_PENDING) next.remove(0);
            p.edit().putString(PENDING, next.toString()).apply();
            return true;
        }
    }

    // ── Bank apps the person added (from 1.11.0) ──────────────────────────────

    /** A name as kept: single spaces, at most 40 characters. */
    private static String cleanName(String name, String pkg) {
        String n = name == null ? "" : name.replaceAll("\\s+", " ").trim();
        if (n.isEmpty()) n = pkg;
        return n.length() > 40 ? n.substring(0, 40).trim() : n;
    }

    private static boolean contains(JSONArray apps, String pkg) {
        for (int i = 0; i < apps.length(); i++) {
            JSONObject a = apps.optJSONObject(i);
            if (a != null && pkg.equals(a.optString("pkg"))) return true;
        }
        return false;
    }

    private static JSONArray without(JSONArray apps, String pkg) {
        JSONArray next = new JSONArray();
        for (int i = 0; i < apps.length(); i++) {
            JSONObject a = apps.optJSONObject(i);
            if (a != null && !pkg.equals(a.optString("pkg"))) next.put(a);
        }
        return next;
    }

    static boolean isAdded(Context context, String pkg) {
        synchronized (LOCK) {
            return contains(array(prefs(context), ADDED), pkg);
        }
    }

    static JSONArray addedApps(Context context) {
        synchronized (LOCK) {
            return array(prefs(context), ADDED);
        }
    }

    /**
     * Adds a bank app found while "Add your bank's app" was open (found), so
     * only an app that showed a rupee amount, and was never a messaging
     * app's, can be added. Returns whether it's added.
     */
    static boolean addApp(Context context, String pkg, String name) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(context);
            JSONArray added = array(p, ADDED);
            if (contains(added, pkg)) return true;
            if (!contains(array(p, FOUND), pkg) || added.length() >= MAX_ADDED) return false;
            try {
                added.put(new JSONObject().put("pkg", pkg).put("name", cleanName(name, pkg)).put("at", System.currentTimeMillis()));
            } catch (JSONException e) {
                return false;
            }
            p.edit().putString(ADDED, added.toString()).putString(FOUND, without(array(p, FOUND), pkg).toString()).apply();
            return true;
        }
    }

    /** Removes an added app, with its notices not read yet. */
    static void removeApp(Context context, String pkg) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(context);
            JSONArray pending = array(p, PENDING);
            JSONArray next = new JSONArray();
            for (int i = 0; i < pending.length(); i++) {
                JSONObject n = pending.optJSONObject(i);
                if (n != null && !pkg.equals(n.optString("pkg"))) next.put(n);
            }
            p.edit().putString(ADDED, without(array(p, ADDED), pkg).toString()).putString(PENDING, next.toString()).apply();
        }
    }

    /** Starts or stops looking at new notifications for a bank app; stopping forgets what was found. */
    static void watch(Context context, boolean on) {
        synchronized (LOCK) {
            SharedPreferences.Editor e = prefs(context).edit();
            if (on) e.putLong(WATCH_UNTIL, System.currentTimeMillis() + WATCH_MS);
            else e.remove(WATCH_UNTIL).remove(FOUND);
            e.apply();
        }
    }

    static boolean watching(Context context) {
        return prefs(context).getLong(WATCH_UNTIL, 0) > System.currentTimeMillis();
    }

    /** An app whose notification showed a rupee amount while looking: its package and name only. Returns whether it's new. */
    static boolean found(Context context, String pkg, String name) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(context);
            JSONArray found = array(p, FOUND);
            if (contains(found, pkg) || contains(array(p, ADDED), pkg) || found.length() >= 20) return false;
            try {
                found.put(new JSONObject().put("pkg", pkg).put("name", cleanName(name, pkg)).put("at", System.currentTimeMillis()));
            } catch (JSONException e) {
                return false;
            }
            p.edit().putString(FOUND, found.toString()).apply();
            return true;
        }
    }

    static JSONArray foundApps(Context context) {
        synchronized (LOCK) {
            return array(prefs(context), FOUND);
        }
    }

    /** Every unread notice, oldest first. */
    static JSONArray pending(Context context) {
        synchronized (LOCK) {
            return array(prefs(context), PENDING);
        }
    }

    static int pendingCount(Context context) {
        return pending(context).length();
    }

    /** Forgets the notices the app has read, remembering their ids for a week. */
    static void acknowledge(Context context, JSONArray ids) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(context);
            long now = System.currentTimeMillis();
            JSONObject seen = object(p, SEEN);
            for (Iterator<String> it = seen.keys(); it.hasNext(); ) {
                if (now - seen.optLong(it.next(), 0) > WEEK_MS) it.remove();
            }
            JSONArray pending = array(p, PENDING);
            JSONArray next = new JSONArray();
            for (int i = 0; i < pending.length(); i++) {
                JSONObject n = pending.optJSONObject(i);
                if (n == null) continue;
                String id = n.optString("id");
                boolean read = false;
                for (int j = 0; j < ids.length(); j++) {
                    if (id.equals(ids.optString(j))) { read = true; break; }
                }
                if (!read) next.put(n);
            }
            try {
                for (int j = 0; j < ids.length(); j++) seen.put(ids.optString(j), now);
            } catch (JSONException ignored) {
                // A key can't be null here; nothing to do.
            }
            p.edit().putString(PENDING, next.toString()).putString(SEEN, seen.toString()).apply();
        }
    }
}
