package studio.littleelsewhere.reaidingcompanion;

import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileWriter;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class MainActivity extends BridgeActivity {

  // Intent di avvio (apertura EPUB o condivisione a freddo), letto dal
  // plugin ShareReceiver al load() e poi azzerato.
  public static Intent launchIntent;

  @Override
  public void onCreate(Bundle savedInstanceState) {
    installCrashLogger();
    launchIntent = getIntent();
    registerPlugin(ShareReceiverPlugin.class);
    registerPlugin(SelfUpdatePlugin.class);
    registerPlugin(DownloadsPlugin.class);
    super.onCreate(savedInstanceState);
    // Zoom (pinch e doppio tap) disattivato: alcuni WebView Samsung permettono lo zoom
    // ignorando il meta viewport, e una visual viewport zoomata sposta le barre fisse.
    if (this.bridge != null && this.bridge.getWebView() != null) {
      android.webkit.WebSettings ws = this.bridge.getWebView().getSettings();
      ws.setSupportZoom(false);
      ws.setBuiltInZoomControls(false);
      ws.setDisplayZoomControls(false);
    }
    handleUpdateIntent(getIntent());
  }

  @Override
  public void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    handleUpdateIntent(intent);
  }

  // La notifica di aggiornamento apre l'app con l'extra co_open_update:
  // il flag resta in SharedPreferences finché il JS non lo consuma.
  private void handleUpdateIntent(Intent i) {
    if (i != null && i.getBooleanExtra("co_open_update", false)) {
      getSharedPreferences("reaidingcompanion_update", MODE_PRIVATE)
        .edit().putBoolean("open_update", true).apply();
    }
  }

  // Diagnostica crash senza adb: lo stack trace finisce su un file
  // timestampato in Download/ReAIding/ (leggibile dal gestore file del
  // telefono) e nello storage interno dell'app. Poi la morte del
  // processo segue il suo normale corso.
  private void installCrashLogger() {
    try {
      final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
      Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
        try {
          String ts = new SimpleDateFormat("yyyy-MM-dd-HHmmss", Locale.ITALY).format(new Date());
          String s = "crash " + ts + " thread=" + t.getName() + "\n" + Log.getStackTraceString(e);
          try {
            File f = new File(getExternalFilesDir(null), "crash-log-" + ts + ".txt");
            FileWriter fw = new FileWriter(f);
            fw.write(s);
            fw.close();
          } catch (Exception ignored) { }
          try {
            android.content.ContentValues cv = new android.content.ContentValues();
            cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, "crash-" + ts + ".txt");
            cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, "text/plain");
            cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH,
              android.os.Environment.DIRECTORY_DOWNLOADS + "/ReAIding/");
            android.net.Uri uri = getContentResolver().insert(
              android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
            if (uri != null) {
              OutputStream os = getContentResolver().openOutputStream(uri);
              if (os != null) { os.write(s.getBytes()); os.flush(); os.close(); }
            }
          } catch (Exception ignored) { }
        } catch (Exception ignored) { }
        if (prev != null) prev.uncaughtException(t, e);
      });
    } catch (Exception ignored) { }
  }
}

