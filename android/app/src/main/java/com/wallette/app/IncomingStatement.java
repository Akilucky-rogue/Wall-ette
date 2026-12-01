package com.wallette.app;

import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;

/**
 * A statement opened in Wall-ette from another app (from 1.13.0): Open with,
 * or Share → Import to Wall-ette, for a PDF, Excel or CSV file
 * (AndroidManifest.xml). The sending app lets Wall-ette read that one file
 * for a while, so it's copied at once into the app's own cache, one statement
 * at a time, and the page takes it from there (PaymentAlertsPlugin
 * .takeStatement), reads it in the import screen and deletes it
 * (services/incomingStatement.ts). Nothing else on the phone is read.
 */
final class IncomingStatement {
    /** Bigger than any statement. Copied only this far, so the page can say so. */
    private static final long MAX_BYTES = 25L * 1024 * 1024;

    final Uri uri;
    final String mime;

    private IncomingStatement(Uri uri, String mime) {
        this.uri = uri;
        this.mime = mime;
    }

    /**
     * The statement an intent opens, or null. Taken off the intent, so
     * Capacitor doesn't pass a viewed file to the page as a link and Share to
     * Wall-ette doesn't read a shared CSV as text.
     */
    static IncomingStatement from(Intent intent) {
        if (intent == null) return null;
        String action = intent.getAction();
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            uri = streamOf(intent);
        }
        if (uri == null || !"content".equals(uri.getScheme())) return null;
        String mime = intent.getType();
        if (!isStatementType(mime) && Intent.ACTION_SEND.equals(action)) return null;
        intent.setAction(Intent.ACTION_MAIN);
        intent.setData(null);
        intent.removeExtra(Intent.EXTRA_STREAM);
        return new IncomingStatement(uri, mime);
    }

    @SuppressWarnings("deprecation")
    private static Uri streamOf(Intent intent) {
        if (Build.VERSION.SDK_INT >= 33) return intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        Object stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        return stream instanceof Uri ? (Uri) stream : null;
    }

    private static boolean isStatementType(String mime) {
        return extensionOf(mime, null) != null;
    }

    /** pdf, xlsx, xls or csv: from the file's name, else its type. Null for anything else. */
    static String extensionOf(String mime, String name) {
        if (name != null) {
            String lower = name.toLowerCase(Locale.ROOT);
            for (String ext : new String[] {"pdf", "xlsx", "xls", "csv"}) {
                if (lower.endsWith("." + ext)) return ext;
            }
        }
        if (mime == null) return null;
        switch (mime.toLowerCase(Locale.ROOT)) {
            case "application/pdf": return "pdf";
            case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": return "xlsx";
            case "application/vnd.ms-excel": return "xls";
            case "text/csv":
            case "text/comma-separated-values": return "csv";
            default: return null;
        }
    }

    /** A name safe for the cache folder, ending in its type's extension. */
    static String safeName(String name, String ext) {
        String base = name == null ? "" : name.replaceAll("[^A-Za-z0-9._ ()-]", "_").trim();
        if (base.toLowerCase(Locale.ROOT).endsWith("." + ext)) base = base.substring(0, base.length() - ext.length() - 1);
        if (base.isEmpty() || base.startsWith(".")) base = "statement";
        if (base.length() > 80) base = base.substring(0, 80);
        return base + "." + ext;
    }

    private static String displayName(Context context, Uri uri) {
        try (Cursor c = context.getContentResolver().query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) return c.getString(0);
        } catch (RuntimeException e) {
            // No name: "statement" it is.
        }
        return null;
    }

    /** Copies it into the cache off the main thread, then tells the page. */
    void copy(Context activity) {
        Context context = activity.getApplicationContext();
        new Thread(() -> {
            try {
                String type = mime != null ? mime : context.getContentResolver().getType(uri);
                String name = displayName(context, uri);
                String ext = extensionOf(type, name);
                if (ext == null) return;
                File dir = new File(context.getCacheDir(), "statements");
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                if (!dir.isDirectory() && !dir.mkdirs()) return;
                File out = new File(dir, safeName(name, ext));
                long total = 0;
                try (InputStream in = context.getContentResolver().openInputStream(uri);
                     OutputStream os = new FileOutputStream(out)) {
                    if (in == null) return;
                    byte[] buffer = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buffer)) > 0) {
                        os.write(buffer, 0, n);
                        total += n;
                        if (total > MAX_BYTES) break;
                    }
                }
                PaymentAlertsPlugin.statementArrived(Uri.fromFile(out).toString(), out.getName());
            } catch (Exception e) {
                // The file couldn't be read (gone, or no longer allowed): nothing arrives.
            }
        }, "IncomingStatement").start();
    }
}
