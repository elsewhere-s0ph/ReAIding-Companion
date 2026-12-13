package studio.littleelsewhere.reaidingcompanion;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

// Plugin "Downloads": salva i file prodotti dall'app (import/export, backup).
// save() apre il selettore di sistema (ACTION_CREATE_DOCUMENT): l'utente sceglie
// nome e cartella e non serve alcun permesso (Storage Access Framework). Se il
// selettore non è disponibile c'è il ripiego silenzioso: MediaStore in
// Download/ReAIding/ su Android 10+, cartella esterna dell'app prima.
// Il payload NON resta in memoria mentre l'app è in background col selettore
// aperto: con file grandi (EPUB con immagini, decine di MB in base64) il
// sistema può uccidere il processo in background e il file creato dal picker
// resta a 0 byte (EPUB "corrotto"). Quindi: decodifica → file temporaneo in
// cache → heap liberato → selettore → al ritorno copia a blocchi da un
// thread in background (openOutputStream "wt": tronca anche in sovrascrittura).
// Capacitor 6: il risultato arriva nel metodo @ActivityCallback "saveResult".
@CapacitorPlugin(name = "Downloads")
public class DownloadsPlugin extends Plugin {

  private File pendingTemp;
  private String pendingName;

  private static String mimeOf(String name) {
    String n = name.toLowerCase();
    if (n.endsWith(".json")) return "application/json";
    if (n.endsWith(".epub")) return "application/epub+zip";
    if (n.endsWith(".mobi")) return "application/x-mobipocket-ebook";
    if (n.endsWith(".azw3") || n.endsWith(".azw")) return "application/vnd.amazon.ebook";
    if (n.endsWith(".pdf")) return "application/pdf";
    if (n.endsWith(".png")) return "image/png";
    if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
    if (n.endsWith(".svg")) return "image/svg+xml";
    if (n.endsWith(".txt") || n.endsWith(".md")) return "text/plain";
    if (n.endsWith(".html") || n.endsWith(".xhtml")) return "text/html";
    if (n.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    if (n.endsWith(".zip")) return "application/zip";
    return "application/octet-stream";
  }

  @PluginMethod
  public void save(PluginCall call) {
    String name = call.getString("filename", "");
    String data = call.getString("data", "");
    if (name == null || name.trim().isEmpty()) { call.reject("nome file mancante"); return; }
    if (data == null || data.isEmpty()) { call.reject("contenuto mancante"); return; }
    name = name.replaceAll("[^A-Za-z0-9._ ()\\-]", "_");

    // pulizia dei temporanei rimasti da sessioni precedenti (>24h)
    try {
      File[] old = getContext().getCacheDir().listFiles(
        (d, n) -> n.startsWith("reaiding-save-"));
      if (old != null) {
        for (File o : old) if (o.lastModified() < System.currentTimeMillis() - 86400000L) o.delete();
      }
    } catch (Exception ignored) { }

    byte[] bytes;
    try { bytes = Base64.decode(data, Base64.DEFAULT); }
    catch (Exception e) { call.reject("contenuto non valido (base64): " + e.getMessage()); return; }

    // 1) il contenuto va subito su file temporaneo, poi si libera la memoria
    File tmp;
    try {
      tmp = File.createTempFile("reaiding-save-", ".bin", getContext().getCacheDir());
      FileOutputStream fo = new FileOutputStream(tmp);
      fo.write(bytes);
      fo.flush();
      fo.close();
    } catch (Exception e) {
      // senza temporaneo non attraversiamo il background: ripiego
      // silenzioso diretto (siamo in primo piano, nessun rischio)
      saveSilently(call, name, bytes);
      return;
    }
    bytes = null;
    try { call.getData().remove("data"); } catch (Exception ignored) { }

    // 2) selettore di sistema: l'utente sceglie nome e cartella
    try {
      Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
      i.addCategory(Intent.CATEGORY_OPENABLE);
      i.setType(mimeOf(name));
      i.putExtra(Intent.EXTRA_TITLE, name);
      if (Build.VERSION.SDK_INT >= 26) {
        try {
          Uri start = DocumentsContract.buildDocumentUri(
            "com.android.externalstorage.documents", "primary:Download/ReAIding");
          i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, start);
        } catch (Exception ignored) { }
      }
      pendingTemp = tmp;
      pendingName = name;
      // Firma Capacitor 6: (PluginCall, Intent, nomeDelCallback @ActivityCallback)
      startActivityForResult(call, i, "saveResult");
      return;
    } catch (Exception e) {
      pendingTemp = null;
      pendingName = null;
    }

    // 3) selettore non disponibile: ripiego silenzioso leggendo dal temporaneo
    saveSilentlyFromTemp(call, name, tmp);
  }

  @ActivityCallback
  private void saveResult(PluginCall call, ActivityResult result) {
    final File tmp = pendingTemp;
    pendingTemp = null;
    final String name = pendingName;
    pendingName = null;
    if (tmp == null) {
      if (call != null) call.reject("contenuto non più disponibile");
      return;
    }
    if (call == null) { tmp.delete(); return; }
    int resultCode = result != null ? result.getResultCode() : Activity.RESULT_CANCELED;
    Intent data = result != null ? result.getData() : null;
    if (resultCode != Activity.RESULT_OK || data == null || data.getData() == null) {
      tmp.delete();
      call.reject("salvataggio annullato");
      return;
    }
    final Uri uri = data.getData();
    // copia a blocchi fuori dal main thread: niente I/O pesante sull'UI
    new Thread(() -> {
      try {
        copyTempToUri(tmp, uri);
        JSObject r = new JSObject();
        r.put("uri", uri.toString());
        String p = uri.getLastPathSegment();
        r.put("path", p == null ? uri.toString() : p);
        call.resolve(r);
      } catch (Exception e) {
        call.reject("salvataggio non riuscito: " + e.getMessage());
      } finally {
        tmp.delete();
      }
    }).start();
  }

  // "wt" tronca sempre il documento, anche sovrascrivendo un file esistente
  // con contenuto più lungo (alcuni provider non troncano con la sola "w").
  private void copyTempToUri(File tmp, Uri uri) throws Exception {
    ContentResolver cr = getContext().getContentResolver();
    OutputStream os;
    try { os = cr.openOutputStream(uri, "wt"); }
    catch (Exception e) { os = null; }
    if (os == null) os = cr.openOutputStream(uri);
    if (os == null) throw new Exception("flusso di scrittura non disponibile");
    InputStream in = new FileInputStream(tmp);
    try {
      byte[] buf = new byte[65536];
      int n;
      while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
      os.flush();
    } finally {
      try { in.close(); } catch (Exception ignored) { }
      try { os.close(); } catch (Exception ignored) { }
    }
  }

  private void saveSilentlyFromTemp(PluginCall call, String name, File tmp) {
    try {
      byte[] bytes = readAll(tmp);
      tmp.delete();
      saveSilently(call, name, bytes);
    } catch (Exception e) {
      tmp.delete();
      call.reject("salvataggio non riuscito: " + e.getMessage());
    }
  }

  private static byte[] readAll(File f) throws Exception {
    FileInputStream fi = new FileInputStream(f);
    try {
      ByteArrayOutputStream bo = new ByteArrayOutputStream();
      byte[] buf = new byte[65536];
      int n;
      while ((n = fi.read(buf)) > 0) bo.write(buf, 0, n);
      return bo.toByteArray();
    } finally {
      fi.close();
    }
  }

  private void saveSilently(PluginCall call, String name, byte[] bytes) {
    try {
      if (Build.VERSION.SDK_INT >= 29) {
        ContentResolver cr = getContext().getContentResolver();
        ContentValues cv = new ContentValues();
        cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        cv.put(MediaStore.MediaColumns.MIME_TYPE, mimeOf(name));
        cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/ReAIding/");
        cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
        if (uri == null) { call.reject("MediaStore ha rifiutato il file"); return; }
        OutputStream os = cr.openOutputStream(uri);
        if (os == null) { call.reject("impossibile aprire il flusso di scrittura"); return; }
        os.write(bytes);
        os.flush();
        os.close();
        cv.clear();
        cv.put(MediaStore.MediaColumns.IS_PENDING, 0);
        cr.update(uri, cv, null, null);
        JSObject r = new JSObject();
        r.put("uri", uri.toString());
        r.put("path", "Download/ReAIding/" + name);
        call.resolve(r);
      } else {
        File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (dir == null) { call.reject("storage esterno non disponibile"); return; }
        if (!dir.exists()) dir.mkdirs();
        File f = new File(dir, name);
        FileOutputStream fo = new FileOutputStream(f);
        fo.write(bytes);
        fo.flush();
        fo.close();
        JSObject r = new JSObject();
        r.put("uri", Uri.fromFile(f).toString());
        r.put("path", f.getAbsolutePath());
        call.resolve(r);
      }
    } catch (Exception e) {
      call.reject("salvataggio non riuscito: " + e.getMessage());
    }
  }
}

