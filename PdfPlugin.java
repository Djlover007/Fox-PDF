package de.foxpdf.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.provider.CalendarContract;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.nl.languageid.LanguageIdentification;
import com.google.mlkit.nl.translate.TranslateLanguage;
import com.google.mlkit.nl.translate.Translation;
import com.google.mlkit.nl.translate.Translator;
import com.google.mlkit.nl.translate.TranslatorOptions;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScannerOptions;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.pdmodel.encryption.AccessPermission;
import com.tom_roush.pdfbox.pdmodel.encryption.InvalidPasswordException;
import com.tom_roush.pdfbox.pdmodel.encryption.StandardProtectionPolicy;

import org.json.JSONArray;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.Locale;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

// Fox PDF: PDFs oeffnen, speichern, ueberschreiben, teilen und drucken.
@CapacitorPlugin(name = "FoxPdf")
public class PdfPlugin extends Plugin {

    private static final String FOLDER = "Fox PDF";
    private JSArray pending = null;

    // ---------- Start / Teilen an Fox PDF ----------
    @Override
    public void load() {
        try {
            PDFBoxResourceLoader.init(getContext().getApplicationContext());
        } catch (Exception e) {
            // Passwortfunktionen dann nicht verfuegbar
        }
        cleanup(new File(getContext().getCacheDir(), "open"));
        cleanup(new File(getContext().getCacheDir(), "out"));
        Activity a = getActivity();
        if (a != null) {
            takeIntent(a.getIntent());
        }
    }

    // Dateien aus "Oeffnen mit" / "Teilen" im Hintergrund einlesen (nie auf dem Haupt-Thread)
    private volatile int copying = 0;

    private void takeIntent(Intent i) {
        final Incoming in = incomingOf(i);
        if (in == null) {
            return;
        }
        if (in.shortcut != null) {
            synchronized (this) {
                pendingShortcut = in.shortcut;
            }
            JSObject s = new JSObject();
            s.put("n", 0);
            notifyListeners("shared", s, true);
            return;
        }
        synchronized (this) {
            copying++;
        }
        new Thread(() -> {
            JSArray f = new JSArray();
            for (Uri u : in.uris) {
                if (f.length() >= 40) {
                    break;
                }
                try {
                    JSObject o = copyIn(u, in.view && canWrite(u, in.flags));
                    if (in.pw != null && !in.pw.isEmpty()) {
                        o.put("pw", in.pw);
                    }
                    if (in.mode != null) {
                        o.put("mode", in.mode);
                    }
                    if (in.from != null) {
                        o.put("from", in.from);
                    }
                    if (in.ret != null) {
                        o.put("ret", in.ret);
                    }
                    if (in.year != null) {
                        o.put("year", in.year);
                    }
                    f.put(o);
                } catch (Exception e) {
                    // Datei ueberspringen
                }
            }
            synchronized (PdfPlugin.this) {
                if (f.length() > 0) {
                    pending = f;
                }
                copying--;
            }
            JSObject o = new JSObject();
            o.put("n", f.length());
            notifyListeners("shared", o, true);
        }).start();
    }

    private static class Incoming {
        ArrayList<Uri> uris = new ArrayList<>();
        boolean view;
        int flags;
        String pw;
        String mode;
        String from;
        String ret;
        String year;
        String shortcut;
    }

    private String pendingShortcut = null;

    private void cleanup(File dir) {
        try {
            File[] l = dir.listFiles();
            if (l == null) {
                return;
            }
            long old = System.currentTimeMillis() - 2L * 24 * 3600 * 1000;
            for (File f : l) {
                if (f.lastModified() < old) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
        } catch (Exception e) {
            // egal
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        takeIntent(intent);
    }

    @PluginMethod
    public synchronized void getShared(PluginCall call) {
        JSObject o = new JSObject();
        o.put("files", pending == null ? new JSArray() : pending);
        o.put("busy", copying > 0);
        if (pendingShortcut != null) {
            o.put("shortcut", pendingShortcut);
        }
        pendingShortcut = null;
        pending = null;
        call.resolve(o);
    }

    // Liest nur aus, WAS geoeffnet werden soll (schnell); das Kopieren passiert im Hintergrund
    private Incoming incomingOf(Intent i) {
        if (i == null) {
            return null;
        }
        String act = i.getAction();
        Incoming in = new Incoming();
        if ("de.foxpdf.SHORTCUT".equals(act)) {
            // Schnellstart vom App-Symbol (lange druecken)
            Uri d = i.getData();
            in.shortcut = d != null && d.getHost() != null ? d.getHost() : "open";
            i.setAction(Intent.ACTION_MAIN);
            return in;
        }
        try {
            if (Intent.ACTION_SEND.equals(act)) {
                Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM);
                if (u != null) {
                    in.uris.add(u);
                }
            } else if (Intent.ACTION_SEND_MULTIPLE.equals(act)) {
                ArrayList<Uri> l = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (l != null) {
                    in.uris.addAll(l);
                }
            } else if ((Intent.ACTION_VIEW.equals(act) || Intent.ACTION_EDIT.equals(act)) && i.getData() != null) {
                in.uris.add(i.getData());
            }
            in.pw = i.getStringExtra("de.foxpdf.PASSWORD");
            in.mode = i.getStringExtra("de.foxpdf.MODE");
            in.from = i.getStringExtra("de.foxpdf.FROM");
            in.ret = i.getStringExtra("de.foxpdf.RETURN");
            in.year = i.getStringExtra("de.foxpdf.YEAR");
        } catch (Exception e) {
            // ignorieren
        }
        if (in.uris.isEmpty()) {
            return null;
        }
        in.view = Intent.ACTION_VIEW.equals(act) || Intent.ACTION_EDIT.equals(act);
        in.flags = i.getFlags();
        i.setAction(Intent.ACTION_MAIN); // nur einmal verarbeiten
        try {
            i.removeExtra("de.foxpdf.PASSWORD");
            i.removeExtra("de.foxpdf.MODE");
            i.removeExtra("de.foxpdf.RETURN");
        } catch (Exception e) {
            // egal
        }
        return in;
    }

    // ---------- Hilfen ----------
    private static String clean(String name) {
        String n = name == null ? "datei" : name.replaceAll("[\\\\/:*?\"<>|\\n\\r]", "_").trim();
        return n.isEmpty() ? "datei" : n;
    }

    private String nameOf(Uri u) {
        String name = null;
        try (Cursor c = getContext().getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) {
                name = c.getString(0);
            }
        } catch (Exception e) {
            // weiter unten
        }
        if (name == null || name.isEmpty()) {
            name = u.getLastPathSegment();
        }
        if (name == null || name.isEmpty()) {
            name = "Dokument.pdf";
        }
        int s = name.lastIndexOf('/');
        if (s >= 0) {
            name = name.substring(s + 1);
        }
        return name;
    }

    private boolean canWrite(Uri u, int flags) {
        if ((flags & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == 0) {
            return false;
        }
        try (Cursor c = getContext().getContentResolver().query(u, new String[]{DocumentsContract.Document.COLUMN_FLAGS}, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) {
                return (c.getInt(0) & DocumentsContract.Document.FLAG_SUPPORTS_WRITE) != 0;
            }
        } catch (Exception e) {
            // keine Dokument-Uri: Schreibrecht wurde aber erteilt
        }
        return true;
    }

    // Kopiert eine Datei in den Zwischenspeicher, damit die Oberflaeche sie schnell lesen kann.
    private JSObject copyIn(Uri u, boolean writable) throws Exception {
        ContentResolver cr = getContext().getContentResolver();
        String name = nameOf(u);
        String mime = cr.getType(u);
        if (mime == null) {
            String l = name.toLowerCase();
            mime = l.endsWith(".pdf") ? "application/pdf" : (l.endsWith(".png") ? "image/png" : "image/jpeg");
        }
        File dir = new File(getContext().getCacheDir(), "open");
        if (!dir.exists() && !dir.mkdirs()) {
            throw new Exception("Zwischenspeicher nicht beschreibbar");
        }
        File f = new File(dir, System.currentTimeMillis() + "-" + Math.abs(u.hashCode() % 10000) + "-" + clean(name));
        long size = 0;
        try (InputStream in = cr.openInputStream(u); OutputStream o = new FileOutputStream(f)) {
            if (in == null) {
                throw new Exception("Datei nicht lesbar");
            }
            byte[] buf = new byte[131072];
            int n;
            while ((n = in.read(buf)) > 0) {
                o.write(buf, 0, n);
                size += n;
            }
        }
        JSObject r = new JSObject();
        r.put("path", f.getAbsolutePath());
        r.put("name", name);
        r.put("type", mime);
        r.put("size", size);
        r.put("uri", u.toString());
        r.put("canWrite", writable);
        return r;
    }

    // Nur Dateien im eigenen Zwischenspeicher duerfen gelesen/weitergegeben werden.
    private File own(String path) throws Exception {
        if (path == null || path.isEmpty()) {
            throw new Exception("Keine Datei");
        }
        if (path.startsWith("file://")) {
            path = Uri.parse(path).getPath();
        }
        File f = new File(path).getCanonicalFile();
        String root = getContext().getCacheDir().getCanonicalPath();
        if (!f.getPath().startsWith(root)) {
            throw new Exception("Datei nicht erlaubt");
        }
        if (!f.exists()) {
            throw new Exception("Datei nicht gefunden");
        }
        return f;
    }

    private static void copy(InputStream in, OutputStream o) throws Exception {
        byte[] buf = new byte[131072];
        int n;
        while ((n = in.read(buf)) > 0) {
            o.write(buf, 0, n);
        }
    }

    private static String err(Exception e, String def) {
        return e.getMessage() == null ? def : e.getMessage();
    }

    // ---------- Oeffnen ueber den Android-Dateiauswahl-Dialog ----------
    @PluginMethod
    public void pick(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        String mime = call.getString("mime", "application/pdf");
        i.setType(mime);
        if ("image/*".equals(mime)) {
            i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*"});
        }
        if (Boolean.TRUE.equals(call.getBoolean("multiple", false))) {
            i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(call, i, "pickDone");
        } catch (Exception e) {
            call.reject("Dateiauswahl nicht verfuegbar");
        }
    }

    @ActivityCallback
    private void pickDone(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            JSObject r = new JSObject();
            r.put("files", new JSArray());
            call.resolve(r);
            return;
        }
        final ArrayList<Uri> uris = new ArrayList<>();
        if (data.getClipData() != null) {
            for (int k = 0; k < data.getClipData().getItemCount(); k++) {
                uris.add(data.getClipData().getItemAt(k).getUri());
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        final int flags = data.getFlags();
        new Thread(() -> {
            JSArray out = new JSArray();
            for (Uri u : uris) {
                try {
                    boolean w = false;
                    try {
                        int take = flags & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                        getContext().getContentResolver().takePersistableUriPermission(u, take);
                        w = canWrite(u, flags);
                    } catch (Exception e) {
                        // ohne dauerhafte Freigabe nur lesen
                    }
                    out.put(copyIn(u, w));
                } catch (Exception e) {
                    // ueberspringen
                }
            }
            JSObject r = new JSObject();
            r.put("files", out);
            call.resolve(r);
        }).start();
    }

    // Ersatzweg zum Lesen, falls die WebView die Datei nicht direkt laden kann.
    @PluginMethod
    public void readChunk(PluginCall call) {
        try {
            File f = own(call.getString("path"));
            long off = call.getLong("offset", 0L);
            int len = call.getInt("length", 1048576);
            try (RandomAccessFile raf = new RandomAccessFile(f, "r")) {
                long total = raf.length();
                int n = (int) Math.max(0, Math.min(len, total - off));
                byte[] b = new byte[n];
                raf.seek(off);
                raf.readFully(b);
                JSObject r = new JSObject();
                r.put("data", Base64.encodeToString(b, Base64.NO_WRAP));
                r.put("total", total);
                r.put("eof", off + n >= total);
                call.resolve(r);
            }
        } catch (Exception e) {
            call.reject(err(e, "Lesen fehlgeschlagen"));
        }
    }

    // ---------- Fertige Datei von der Oberflaeche uebernehmen (stueckweise) ----------
    @PluginMethod
    public void tmpWrite(PluginCall call) {
        try {
            File dir = new File(getContext().getCacheDir(), "out");
            if (!dir.exists() && !dir.mkdirs()) {
                throw new Exception("Zwischenspeicher nicht beschreibbar");
            }
            File f = new File(dir, clean(call.getString("name", "datei.pdf")));
            boolean append = Boolean.TRUE.equals(call.getBoolean("append", false));
            byte[] b = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
            try (FileOutputStream o = new FileOutputStream(f, append)) {
                o.write(b);
            }
            JSObject r = new JSObject();
            r.put("path", f.getAbsolutePath());
            r.put("size", f.length());
            call.resolve(r);
        } catch (Exception e) {
            call.reject(err(e, "Schreiben fehlgeschlagen"));
        }
    }

    // ---------- Speichern in Download/Fox PDF (oder Bilder/Fox PDF) ----------
    @PluginMethod
    public void saveDownload(PluginCall call) {
        final String name = clean(call.getString("name", "Dokument.pdf"));
        final String mime = call.getString("mime", "application/pdf");
        final boolean pics = "Pictures".equals(call.getString("dir", "Download"));
        final String sub = call.getString("folder", "");
        final String path = call.getString("path");
        new Thread(() -> {
            try {
                File src = own(path);
                String base = pics ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS;
                String rel = FOLDER + (sub == null || sub.isEmpty() ? "" : "/" + clean(sub));
                JSObject r = new JSObject();
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver cr = getContext().getContentResolver();
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                    v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                    v.put(MediaStore.MediaColumns.RELATIVE_PATH, base + "/" + rel);
                    v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    Uri coll = pics ? MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                            : MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                    Uri uri = cr.insert(coll, v);
                    if (uri == null) {
                        throw new Exception("Android hat das Speichern abgelehnt");
                    }
                    try (InputStream in = new FileInputStream(src); OutputStream o = cr.openOutputStream(uri)) {
                        if (o == null) {
                            throw new Exception("Datei nicht beschreibbar");
                        }
                        copy(in, o);
                    }
                    v.clear();
                    v.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    cr.update(uri, v, null, null);
                    r.put("uri", uri.toString());
                    r.put("name", nameOf(uri));
                } else {
                    File dir = new File(Environment.getExternalStoragePublicDirectory(base), rel);
                    if (!dir.exists() && !dir.mkdirs()) {
                        throw new Exception("Ordner nicht anlegbar (Speicher-Berechtigung?)");
                    }
                    File f = new File(dir, name);
                    int k = 2;
                    while (f.exists()) {
                        int dot = name.lastIndexOf('.');
                        f = new File(dir, (dot > 0 ? name.substring(0, dot) : name) + " (" + k++ + ")" + (dot > 0 ? name.substring(dot) : ""));
                    }
                    try (InputStream in = new FileInputStream(src); FileOutputStream o = new FileOutputStream(f)) {
                        copy(in, o);
                    }
                    r.put("uri", Uri.fromFile(f).toString());
                    r.put("name", f.getName());
                }
                r.put("folder", (pics ? "Bilder" : "Download") + " › " + rel.replace("/", " › "));
                call.resolve(r);
            } catch (Exception e) {
                call.reject(err(e, "Speichern fehlgeschlagen"));
            }
        }).start();
    }

    // ---------- Original ueberschreiben ----------
    @PluginMethod
    public void saveUri(PluginCall call) {
        final String path = call.getString("path");
        final String uri = call.getString("uri", "");
        new Thread(() -> {
            try {
                File src = own(path);
                Uri u = Uri.parse(uri);
                OutputStream o = null;
                try {
                    o = getContext().getContentResolver().openOutputStream(u, "wt");
                } catch (Exception e) {
                    // manche Anbieter kennen "wt" nicht
                }
                if (o == null) {
                    o = getContext().getContentResolver().openOutputStream(u, "w");
                }
                if (o == null) {
                    throw new Exception("Original nicht beschreibbar");
                }
                try (InputStream in = new FileInputStream(src); OutputStream out = o) {
                    copy(in, out);
                }
                call.resolve();
            } catch (SecurityException e) {
                call.reject("Keine Schreibrechte mehr fuer das Original. Bitte als Kopie speichern.");
            } catch (Exception e) {
                call.reject(err(e, "Ueberschreiben fehlgeschlagen"));
            }
        }).start();
    }

    // ---------- Speichern unter (Ort selbst waehlen) ----------
    @PluginMethod
    public void saveAs(PluginCall call) {
        try {
            own(call.getString("path"));
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType(call.getString("mime", "application/pdf"));
            i.putExtra(Intent.EXTRA_TITLE, clean(call.getString("name", "Dokument.pdf")));
            startActivityForResult(call, i, "saveAsDone");
        } catch (Exception e) {
            call.reject(err(e, "Speichern unter nicht moeglich"));
        }
    }

    @ActivityCallback
    private void saveAsDone(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("abgebrochen");
            return;
        }
        final Uri u = data.getData();
        final String path = call.getString("path");
        new Thread(() -> {
            try {
                File src = own(path);
                try (InputStream in = new FileInputStream(src); OutputStream o = getContext().getContentResolver().openOutputStream(u, "w")) {
                    if (o == null) {
                        throw new Exception("Ziel nicht beschreibbar");
                    }
                    copy(in, o);
                }
                boolean w = false;
                try {
                    getContext().getContentResolver().takePersistableUriPermission(u,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    w = true;
                } catch (Exception e) {
                    // nicht dauerhaft
                }
                JSObject r = new JSObject();
                r.put("uri", u.toString());
                r.put("name", nameOf(u));
                r.put("canWrite", w);
                call.resolve(r);
            } catch (Exception e) {
                call.reject(err(e, "Speichern fehlgeschlagen"));
            }
        }).start();
    }

    private File outFile(String name) throws Exception {
        File dir = new File(getContext().getCacheDir(), "out");
        if (!dir.exists() && !dir.mkdirs()) {
            throw new Exception("Zwischenspeicher nicht beschreibbar");
        }
        return new File(dir, System.currentTimeMillis() + "-" + name);
    }

    // ---------- Texterkennung (offline, ML Kit): Bild -> Zeilen und Woerter mit Position ----------
    @PluginMethod
    public void ocr(PluginCall call) {
        final String path = call.getString("path");
        new Thread(() -> {
            TextRecognizer rec = null;
            Bitmap bm = null;
            try {
                File f = own(path);
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                BitmapFactory.decodeFile(f.getAbsolutePath(), o);
                int s = 1;
                while (Math.max(o.outWidth, o.outHeight) / s > 3000) {
                    s *= 2;
                }
                BitmapFactory.Options o2 = new BitmapFactory.Options();
                o2.inSampleSize = s;
                bm = BitmapFactory.decodeFile(f.getAbsolutePath(), o2);
                if (bm == null) {
                    throw new Exception("Bild nicht lesbar");
                }
                rec = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
                Text t = Tasks.await(rec.process(InputImage.fromBitmap(bm, 0)));
                JSArray lines = new JSArray();
                for (Text.TextBlock bl : t.getTextBlocks()) {
                    for (Text.Line ln : bl.getLines()) {
                        Rect r = ln.getBoundingBox();
                        if (r == null) {
                            continue;
                        }
                        JSObject l = new JSObject();
                        l.put("t", ln.getText());
                        l.put("x", r.left);
                        l.put("y", r.top);
                        l.put("w", r.width());
                        l.put("h", r.height());
                        JSArray words = new JSArray();
                        for (Text.Element el : ln.getElements()) {
                            Rect er = el.getBoundingBox();
                            if (er == null) {
                                continue;
                            }
                            JSObject w = new JSObject();
                            w.put("t", el.getText());
                            w.put("x", er.left);
                            w.put("y", er.top);
                            w.put("w", er.width());
                            w.put("h", er.height());
                            words.put(w);
                        }
                        l.put("words", words);
                        lines.put(l);
                    }
                }
                JSObject res = new JSObject();
                res.put("w", bm.getWidth());
                res.put("h", bm.getHeight());
                res.put("lines", lines);
                call.resolve(res);
            } catch (Exception e) {
                call.reject(err(e, "Texterkennung fehlgeschlagen"));
            } finally {
                if (rec != null) {
                    rec.close();
                }
                if (bm != null) {
                    bm.recycle();
                }
            }
        }).start();
    }

    // ---------- Passwort setzen (AES-256) ----------
    @PluginMethod
    public void protect(PluginCall call) {
        final String path = call.getString("path");
        final String pw = call.getString("pw", "");
        final String old = call.getString("old", "");
        new Thread(() -> {
            try {
                if (pw == null || pw.isEmpty()) {
                    throw new Exception("Kein Passwort");
                }
                File src = own(path);
                File out = outFile("geschuetzt.pdf");
                try (PDDocument doc = PDDocument.load(src, old == null ? "" : old)) {
                    if (doc.isEncrypted()) {
                        doc.setAllSecurityToBeRemoved(true);
                    }
                    AccessPermission ap = new AccessPermission();
                    StandardProtectionPolicy spp = new StandardProtectionPolicy(UUID.randomUUID().toString(), pw, ap);
                    spp.setEncryptionKeyLength(256);
                    doc.protect(spp);
                    doc.save(out);
                }
                JSObject r = new JSObject();
                r.put("path", out.getAbsolutePath());
                call.resolve(r);
            } catch (InvalidPasswordException e) {
                call.reject("Das alte Passwort der Datei stimmt nicht");
            } catch (Exception e) {
                call.reject(err(e, "Passwort setzen fehlgeschlagen"));
            }
        }).start();
    }

    // ---------- Passwort / Schutz entfernen ----------
    @PluginMethod
    public void unprotect(PluginCall call) {
        final String path = call.getString("path");
        final String pw = call.getString("pw", "");
        final boolean useSaved = Boolean.TRUE.equals(call.getBoolean("saved", false));
        new Thread(() -> {
            try {
                File src = own(path);
                File out = outFile("offen.pdf");
                // Erst das angegebene Passwort, dann die gespeicherten probieren
                ArrayList<String> tryList = new ArrayList<>();
                tryList.add(pw == null ? "" : pw);
                int own = 1;
                if (useSaved) {
                    for (String s : pwLoad()) {
                        if (!tryList.contains(s)) {
                            tryList.add(s);
                        }
                    }
                }
                for (int k = 0; k < tryList.size(); k++) {
                    String p = tryList.get(k);
                    try (PDDocument doc = PDDocument.load(src, p)) {
                        doc.setAllSecurityToBeRemoved(true);
                        doc.save(out);
                    } catch (InvalidPasswordException e) {
                        continue;
                    }
                    JSObject r = new JSObject();
                    r.put("path", out.getAbsolutePath());
                    r.put("pw", p);
                    r.put("fromSaved", k >= own);
                    call.resolve(r);
                    return;
                }
                call.reject("Passwort falsch");
            } catch (Exception e) {
                call.reject(err(e, "Schutz entfernen fehlgeschlagen"));
            }
        }).start();
    }

    // ---------- Gespeicherte PDF-Passwoerter (verschluesselt mit dem Android-Schluesselspeicher) ----------
    private static final String PW_KEY = "foxpdf_pw";

    private SharedPreferences pwPrefs() {
        return getContext().getSharedPreferences(PW_KEY, Context.MODE_PRIVATE);
    }

    private SecretKey pwSecret() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias(PW_KEY)) {
            KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            kg.init(new KeyGenParameterSpec.Builder(PW_KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build());
            kg.generateKey();
        }
        return ((KeyStore.SecretKeyEntry) ks.getEntry(PW_KEY, null)).getSecretKey();
    }

    private synchronized ArrayList<String> pwLoad() {
        ArrayList<String> out = new ArrayList<>();
        try {
            String s = pwPrefs().getString("list", null);
            if (s == null || !s.contains(":")) {
                return out;
            }
            String[] p = s.split(":", 2);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, pwSecret(), new GCMParameterSpec(128, Base64.decode(p[0], Base64.NO_WRAP)));
            JSONArray a = new JSONArray(new String(c.doFinal(Base64.decode(p[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
            for (int i = 0; i < a.length(); i++) {
                out.add(a.getString(i));
            }
        } catch (Exception e) {
            // nichts gespeichert oder Schluessel weg
        }
        return out;
    }

    private synchronized void pwStore(ArrayList<String> l) throws Exception {
        if (l.isEmpty()) {
            pwPrefs().edit().remove("list").apply();
            return;
        }
        JSONArray a = new JSONArray();
        for (String s : l) {
            a.put(s);
        }
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, pwSecret());
        byte[] ct = c.doFinal(a.toString().getBytes(StandardCharsets.UTF_8));
        pwPrefs().edit().putString("list", Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP)).apply();
    }

    private static String pwMask(String s) {
        if (s.length() <= 4) {
            return "••••";
        }
        StringBuilder b = new StringBuilder();
        b.append(s.charAt(0));
        for (int i = 1; i < s.length() - 1; i++) {
            b.append('•');
        }
        b.append(s.charAt(s.length() - 1));
        return b.toString();
    }

    @PluginMethod
    public void pwList(PluginCall call) {
        JSArray a = new JSArray();
        for (String s : pwLoad()) {
            a.put(pwMask(s));
        }
        JSObject o = new JSObject();
        o.put("items", a);
        call.resolve(o);
    }

    @PluginMethod
    public void pwSave(PluginCall call) {
        if (Build.VERSION.SDK_INT < 23) {
            call.reject("Dein Android ist zu alt für sicheres Speichern");
            return;
        }
        String pw = call.getString("pw", "");
        if (pw == null || pw.isEmpty()) {
            call.resolve();
            return;
        }
        try {
            ArrayList<String> l = pwLoad();
            l.remove(pw);
            l.add(0, pw);
            while (l.size() > 20) {
                l.remove(l.size() - 1);
            }
            pwStore(l);
            call.resolve();
        } catch (Exception e) {
            call.reject(err(e, "Passwort speichern fehlgeschlagen"));
        }
    }

    @PluginMethod
    public void pwDel(PluginCall call) {
        try {
            ArrayList<String> l = pwLoad();
            int i = call.getInt("i", -1);
            if (i < 0) {
                l.clear();
            } else if (i < l.size()) {
                l.remove(i);
            }
            pwStore(l);
            call.resolve();
        } catch (Exception e) {
            call.reject(err(e, "Löschen fehlgeschlagen"));
        }
    }

    // ---------- Drucken ueber den Android-Druckdienst ----------
    @PluginMethod
    public void print(PluginCall call) {
        final File f;
        try {
            f = own(call.getString("path"));
        } catch (Exception e) {
            call.reject(err(e, "Datei fehlt"));
            return;
        }
        final String name = clean(call.getString("name", "Dokument.pdf"));
        final int pages = call.getInt("pages", 0);
        final Activity act = getActivity();
        if (act == null) {
            call.reject("App nicht bereit");
            return;
        }
        act.runOnUiThread(() -> {
            try {
                PrintManager pm = (PrintManager) act.getSystemService(Context.PRINT_SERVICE);
                if (pm == null) {
                    call.reject("Kein Druckdienst auf diesem Handy");
                    return;
                }
                PrintDocumentAdapter ad = new PrintDocumentAdapter() {
                    @Override
                    public void onLayout(PrintAttributes oldA, PrintAttributes newA, CancellationSignal cs,
                                         LayoutResultCallback cb, Bundle extras) {
                        if (cs.isCanceled()) {
                            cb.onLayoutCancelled();
                            return;
                        }
                        PrintDocumentInfo info = new PrintDocumentInfo.Builder(name)
                                .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                                .setPageCount(pages > 0 ? pages : PrintDocumentInfo.PAGE_COUNT_UNKNOWN)
                                .build();
                        cb.onLayoutFinished(info, true);
                    }

                    @Override
                    public void onWrite(PageRange[] ranges, ParcelFileDescriptor dest, CancellationSignal cs,
                                        WriteResultCallback cb) {
                        try (InputStream in = new FileInputStream(f);
                             OutputStream o = new FileOutputStream(dest.getFileDescriptor())) {
                            copy(in, o);
                            if (cs.isCanceled()) {
                                cb.onWriteCancelled();
                            } else {
                                cb.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES});
                            }
                        } catch (Exception e) {
                            cb.onWriteFailed(err(e, "Druckdatei fehlerhaft"));
                        }
                    }
                };
                PrintAttributes attrs = new PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .build();
                pm.print(name, ad, attrs);
                call.resolve();
            } catch (Exception e) {
                call.reject(err(e, "Drucken fehlgeschlagen"));
            }
        });
    }

    // ---------- Teilen (WhatsApp, Mail, Drive ...) ----------
    @PluginMethod
    public void share(PluginCall call) {
        try {
            Context ctx = getContext();
            String mime = call.getString("mime", "application/pdf");
            ArrayList<Uri> uris = new ArrayList<>();
            JSONArray l = call.getArray("paths", new JSArray());
            for (int k = 0; k < l.length(); k++) {
                uris.add(FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".foxupdate", own(l.getString(k))));
            }
            String one = call.getString("path", "");
            if (one != null && !one.isEmpty()) {
                uris.add(FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".foxupdate", own(one)));
            }
            if (uris.isEmpty()) {
                throw new Exception("Nichts zum Teilen");
            }
            String pkg = call.getString("pkg", "");
            Intent i;
            if (uris.size() == 1) {
                i = new Intent(Intent.ACTION_SEND);
                i.putExtra(Intent.EXTRA_STREAM, uris.get(0));
                i.setClipData(android.content.ClipData.newRawUri("", uris.get(0)));
            } else {
                i = new Intent(Intent.ACTION_SEND_MULTIPLE);
                i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                android.content.ClipData cd = android.content.ClipData.newRawUri("", uris.get(0));
                for (int k = 1; k < uris.size(); k++) {
                    cd.addItem(new android.content.ClipData.Item(uris.get(k)));
                }
                i.setClipData(cd);
            }
            i.setType(mime);
            String subject = call.getString("subject", "");
            if (subject != null && !subject.isEmpty()) {
                i.putExtra(Intent.EXTRA_SUBJECT, subject);
            }
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            JSObject ex = call.getObject("extras", null);
            if (ex != null) {
                java.util.Iterator<String> it = ex.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    i.putExtra(k, ex.getString(k));
                }
            }
            if (pkg != null && !pkg.isEmpty()) {
                // direkt an eine bestimmte App (z. B. Fox Lohn)
                i.setPackage(pkg);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    getActivity().startActivity(i);
                    call.resolve();
                } catch (android.content.ActivityNotFoundException e) {
                    call.reject("App nicht installiert oder zu alt");
                }
                return;
            }
            Intent ch = Intent.createChooser(i, "Senden mit");
            ch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(ch);
            call.resolve();
        } catch (Exception e) {
            call.reject(err(e, "Teilen fehlgeschlagen"));
        }
    }

    // ---------- Mit anderer App oeffnen ----------
    @PluginMethod
    public void openWith(PluginCall call) {
        try {
            Context ctx = getContext();
            Uri u = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".foxupdate", own(call.getString("path")));
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(u, call.getString("mime", "application/pdf"));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent ch = Intent.createChooser(i, "Oeffnen mit");
            ch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(ch);
            call.resolve();
        } catch (Exception e) {
            call.reject(err(e, "Keine passende App gefunden"));
        }
    }

    // ---------- Text teilen ----------
    @PluginMethod
    public void shareText(PluginCall call) {
        try {
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("text/plain");
            i.putExtra(Intent.EXTRA_TEXT, call.getString("text", ""));
            String sub = call.getString("subject", "");
            if (sub != null && !sub.isEmpty()) {
                i.putExtra(Intent.EXTRA_SUBJECT, sub);
            }
            Intent ch = Intent.createChooser(i, call.getString("title", "Teilen"));
            ch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(ch);
            call.resolve();
        } catch (Exception e) {
            call.reject(err(e, "Teilen fehlgeschlagen"));
        }
    }

    // ---------- Zwischenablage ----------
    @PluginMethod
    public void copy(PluginCall call) {
        try {
            android.content.ClipboardManager cm = (android.content.ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
            cm.setPrimaryClip(android.content.ClipData.newPlainText("Fox PDF", call.getString("text", "")));
            call.resolve();
        } catch (Exception e) {
            call.reject(err(e, "Kopieren fehlgeschlagen"));
        }
    }

    // ---------- Termin in den Kalender (oeffnet die Kalender-App) ----------
    @PluginMethod
    public void calendarAdd(PluginCall call) {
        try {
            String d = call.getString("date", "");
            String[] p = d.split("-");
            java.util.Calendar c = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC"));
            c.clear();
            c.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]), 0, 0, 0);
            long t = c.getTimeInMillis();
            Intent i = new Intent(Intent.ACTION_INSERT).setData(CalendarContract.Events.CONTENT_URI)
                    .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, t)
                    .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, t + 86400000L)
                    .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, true)
                    .putExtra(CalendarContract.Events.TITLE, call.getString("title", "Frist"))
                    .putExtra(CalendarContract.Events.DESCRIPTION, call.getString("desc", ""));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(i);
            call.resolve();
        } catch (android.content.ActivityNotFoundException e) {
            call.reject("Keine Kalender-App gefunden");
        } catch (Exception e) {
            call.reject(err(e, "Kalender nicht erreichbar"));
        }
    }

    // ---------- QR-Codes (z. B. GiroCode auf Rechnungen) ----------
    @PluginMethod
    public void barcodes(PluginCall call) {
        final String path = call.getString("path");
        new Thread(() -> {
            BarcodeScanner sc = null;
            try {
                File f = own(path);
                Bitmap bm = BitmapFactory.decodeFile(f.getAbsolutePath());
                if (bm == null) {
                    throw new Exception("Bild nicht lesbar");
                }
                sc = BarcodeScanning.getClient(new BarcodeScannerOptions.Builder()
                        .setBarcodeFormats(Barcode.FORMAT_QR_CODE, Barcode.FORMAT_DATA_MATRIX, Barcode.FORMAT_AZTEC)
                        .build());
                java.util.List<Barcode> list = Tasks.await(sc.process(InputImage.fromBitmap(bm, 0)));
                JSArray a = new JSArray();
                for (Barcode b : list) {
                    if (b.getRawValue() != null) {
                        a.put(b.getRawValue());
                    }
                }
                bm.recycle();
                JSObject o = new JSObject();
                o.put("codes", a);
                call.resolve(o);
            } catch (Exception e) {
                call.reject(err(e, "QR-Code lesen fehlgeschlagen"));
            } finally {
                if (sc != null) {
                    sc.close();
                }
            }
        }).start();
    }

    // ---------- Uebersetzen (auf dem Handy, Sprachpaket wird einmalig geladen) ----------
    @PluginMethod
    public void translate(PluginCall call) {
        new Thread(() -> {
            Translator tr = null;
            try {
                JSArray in = call.getArray("texts", new JSArray());
                String from = call.getString("from", "");
                String to = call.getString("to", "de");
                if (from == null || from.isEmpty()) {
                    StringBuilder sb = new StringBuilder();
                    for (int k = 0; k < in.length() && sb.length() < 1500; k++) {
                        sb.append(in.getString(k)).append(' ');
                    }
                    from = Tasks.await(LanguageIdentification.getClient().identifyLanguage(sb.toString()));
                }
                JSObject o = new JSObject();
                o.put("from", from);
                if ("und".equals(from) || from.equals(to)) {
                    o.put("texts", new JSArray());
                    o.put("same", true);
                    call.resolve(o);
                    return;
                }
                String src = TranslateLanguage.fromLanguageTag(from);
                String dst = TranslateLanguage.fromLanguageTag(to);
                if (src == null || dst == null) {
                    call.reject("Diese Sprache kann Fox PDF nicht übersetzen (" + from + ")");
                    return;
                }
                tr = Translation.getClient(new TranslatorOptions.Builder().setSourceLanguage(src).setTargetLanguage(dst).build());
                JSObject st = new JSObject();
                st.put("stage", "download");
                notifyListeners("tr", st);
                Tasks.await(tr.downloadModelIfNeeded(new DownloadConditions.Builder().build()));
                JSArray out = new JSArray();
                for (int k = 0; k < in.length(); k++) {
                    String s = in.getString(k);
                    out.put(s == null || s.trim().isEmpty() ? "" : Tasks.await(tr.translate(s)));
                    if (k % 5 == 0) {
                        JSObject pr = new JSObject();
                        pr.put("stage", "run");
                        pr.put("i", k);
                        pr.put("n", in.length());
                        notifyListeners("tr", pr);
                    }
                }
                o.put("texts", out);
                call.resolve(o);
            } catch (Exception e) {
                call.reject(err(e, "Übersetzen fehlgeschlagen – beim ersten Mal braucht es Internet für das Sprachpaket"));
            } finally {
                if (tr != null) {
                    tr.close();
                }
            }
        }).start();
    }

    // ---------- Monatliche Belege-Erinnerung ----------
    @PluginMethod
    public void remind(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        int day = call.getInt("day", 1);
        getContext().getSharedPreferences(FoxReminder.PREF, Context.MODE_PRIVATE).edit().putBoolean("on", on).putInt("day", Math.max(1, Math.min(28, day))).apply();
        FoxReminder.schedule(getContext());
        boolean perm = true;
        boolean quiet = Boolean.TRUE.equals(call.getBoolean("quiet", false));
        if (on && !quiet && Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(getContext(), "android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            perm = false;
            try {
                androidx.core.app.ActivityCompat.requestPermissions(getActivity(), new String[]{"android.permission.POST_NOTIFICATIONS"}, 7311);
            } catch (Exception e) {
                // egal
            }
        }
        JSObject o = new JSObject();
        o.put("perm", perm);
        call.resolve(o);
    }

    @PluginMethod
    public void remindTest(PluginCall call) {
        FoxReminder.show(getContext());
        call.resolve();
    }

    // ---------- Vorlesen (Android-Sprachausgabe) ----------
    private TextToSpeech tts = null;
    private boolean ttsReady = false;
    private final ArrayList<String[]> ttsQueue = new ArrayList<>();

    private void ttsInit() {
        if (tts != null) {
            return;
        }
        tts = new TextToSpeech(getContext(), status -> {
            if (status != TextToSpeech.SUCCESS) {
                JSObject o = new JSObject();
                o.put("ev", "error");
                o.put("msg", "Keine Sprachausgabe auf dem Handy");
                notifyListeners("tts", o);
                return;
            }
            int r = tts.setLanguage(Locale.GERMANY);
            if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.GERMAN);
            }
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String id) {
                    JSObject o = new JSObject();
                    o.put("ev", "start");
                    o.put("id", id);
                    notifyListeners("tts", o);
                }

                @Override
                public void onDone(String id) {
                    JSObject o = new JSObject();
                    o.put("ev", "done");
                    o.put("id", id);
                    notifyListeners("tts", o);
                }

                @Override
                public void onError(String id) {
                    JSObject o = new JSObject();
                    o.put("ev", "error");
                    o.put("id", id);
                    notifyListeners("tts", o);
                }
            });
            synchronized (ttsQueue) {
                ttsReady = true;
                for (String[] q : ttsQueue) {
                    ttsSay(q[0], q[1], q[2], false);
                }
                ttsQueue.clear();
            }
        });
    }

    private void ttsSay(String text, String id, String rate, boolean flush) {
        try {
            tts.setSpeechRate(Float.parseFloat(rate));
        } catch (Exception e) {
            // Standardtempo
        }
        Bundle b = new Bundle();
        tts.speak(text, flush ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, b, id);
    }

    @PluginMethod
    public void ttsSpeak(PluginCall call) {
        String text = call.getString("text", "");
        String id = call.getString("id", "x");
        String rate = String.valueOf(call.getFloat("rate", 1f));
        boolean flush = Boolean.TRUE.equals(call.getBoolean("flush", false));
        if (text == null || text.trim().isEmpty()) {
            call.resolve();
            return;
        }
        if (text.length() > 3900) {
            text = text.substring(0, 3900);
        }
        ttsInit();
        synchronized (ttsQueue) {
            if (!ttsReady) {
                if (flush) {
                    ttsQueue.clear();
                }
                ttsQueue.add(new String[]{text, id, rate});
            } else {
                ttsSay(text, id, rate, flush);
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void ttsStop(PluginCall call) {
        synchronized (ttsQueue) {
            ttsQueue.clear();
        }
        if (tts != null) {
            tts.stop();
        }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception e) {
                // egal
            }
            tts = null;
        }
        super.handleOnDestroy();
    }

    // ---------- Fingerabdruck / Displaysperre ----------
    private int bioKinds() {
        return Build.VERSION.SDK_INT >= 30
                ? (BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL)
                : BiometricManager.Authenticators.BIOMETRIC_WEAK;
    }

    @PluginMethod
    public void bioCheck(PluginCall call) {
        JSObject o = new JSObject();
        android.app.KeyguardManager km = (android.app.KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
        boolean secure = km != null && km.isDeviceSecure();
        int r = BiometricManager.from(getContext()).canAuthenticate(bioKinds());
        boolean ok = secure || r == BiometricManager.BIOMETRIC_SUCCESS;
        o.put("ok", ok);
        o.put("why", ok ? "" : "Auf dem Handy ist noch kein Fingerabdruck und keine Displaysperre (PIN, Muster) eingerichtet");
        call.resolve(o);
    }

    @PluginMethod
    public void bioAuth(PluginCall call) {
        final Activity act = getActivity();
        if (!(act instanceof FragmentActivity)) {
            call.reject("App nicht bereit");
            return;
        }
        final String title = call.getString("title", "Fox PDF entsperren");
        final String sub = call.getString("sub", "Fingerabdruck, Gesicht oder Displaysperre");
        act.runOnUiThread(() -> {
            try {
                final boolean[] done = {false};
                BiometricPrompt bp = new BiometricPrompt((FragmentActivity) act, ContextCompat.getMainExecutor(act), new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        if (done[0]) {
                            return;
                        }
                        done[0] = true;
                        call.resolve();
                    }

                    @Override
                    public void onAuthenticationError(int code, CharSequence msg) {
                        if (done[0]) {
                            return;
                        }
                        done[0] = true;
                        call.reject(msg == null ? "Abgebrochen" : msg.toString(), String.valueOf(code));
                    }
                });
                BiometricPrompt.PromptInfo.Builder b = new BiometricPrompt.PromptInfo.Builder()
                        .setTitle(title)
                        .setSubtitle(sub);
                if (Build.VERSION.SDK_INT >= 30) {
                    b.setAllowedAuthenticators(bioKinds());
                } else {
                    b.setDeviceCredentialAllowed(true);
                }
                bp.authenticate(b.build());
            } catch (Exception e) {
                call.reject(err(e, "Entsperren nicht möglich"));
            }
        });
    }
}
