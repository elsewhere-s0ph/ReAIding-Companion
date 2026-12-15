package studio.littleelsewhere.reaidingcompanion;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import androidx.core.content.FileProvider;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.security.MessageDigest;
import java.util.concurrent.TimeUnit;

// Plugin "SelfUpdate": il JS può leggere la versione installata, schedulare i
// controlli periodici e scaricare + installare l'APK dell'ultima release,
// con verifica SHA-256 prima di lanciare l'installer.
@CapacitorPlugin(name = "SelfUpdate")
public class SelfUpdatePlugin extends Plugin {

  private Handler poller;

  @PluginMethod
  public void getInstalledVersion(PluginCall call) {
    JSObject o = new JSObject();
    try {
      PackageInfo pi = getContext().getPackageManager()
        .getPackageInfo(getContext().getPackageName(), 0);
      o.put("version", pi.versionName);
      o.put("versionCode", pi.versionCode);
    } catch (Exception e) {
      o.put("version", "0.0.0");
      o.put("versionCode", 0);
    }
    call.resolve(o);
  }

  @PluginMethod
  public void canInstall(PluginCall call) {
    // canRequestPackageInstalls() sta su PackageManager, non su Context (API 26+)
    boolean ok = Build.VERSION.SDK_INT < Build.VERSION_CODES.O
      || getContext().getPackageManager().canRequestPackageInstalls();
    JSObject o = new JSObject();
    o.put("can", ok);
    call.resolve(o);
  }

  @PluginMethod
  public void openInstallSettings(PluginCall call) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:" + getContext().getPackageName()));
      i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(i);
    }
    call.resolve();
  }

  // Notifiche (API 33+): Activity.requestPermissions è puro Android, non
  // dipende dalle firme di Capacitor che cambiano tra versioni.
  @PluginMethod
  public void requestNotificationPermission(PluginCall call) {
    if (Build.VERSION.SDK_INT >= 33) {
      Activity activity = getBridge() != null ? getBridge().getActivity() : null;
      if (activity != null) {
        activity.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1002);
      }
    }
    call.resolve();
  }

  @PluginMethod
  public void scheduleBackgroundChecks(PluginCall call) {
    try {
      Constraints c = new Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED).build();
      PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(
        UpdateCheckWorker.class, 12, TimeUnit.HOURS).setConstraints(c).build();
      WorkManager.getInstance(getContext()).enqueueUniquePeriodicWork(
        "reaidingcompanion_update_check", ExistingPeriodicWorkPolicy.KEEP, req);
      call.resolve();
    } catch (Exception e) {
      call.reject("schedulazione non riuscita: " + e.getMessage());
    }
  }

  // Disattiva i controlli periodici (impostazione "Controlli in background")
  @PluginMethod
  public void cancelBackgroundChecks(PluginCall call) {
    try {
      WorkManager.getInstance(getContext()).cancelUniqueWork("reaidingcompanion_update_check");
      call.resolve();
    } catch (Exception e) {
      call.reject("annullamento non riuscito: " + e.getMessage());
    }
  }

  @PluginMethod
  public void consumeOpenUpdateFlag(PluginCall call) {
    android.content.SharedPreferences prefs =
      getContext().getSharedPreferences("reaidingcompanion_update", Context.MODE_PRIVATE);
    boolean open = prefs.getBoolean("open_update", false);
    if (open) prefs.edit().remove("open_update").apply();
    JSObject o = new JSObject();
    o.put("open", open);
    call.resolve(o);
  }

  // downloadAndInstall({ url, sha256 }): scarica con DownloadManager, mostra il
  // progresso ("progress"), verifica lo SHA-256 e lancia l'installer.
  @PluginMethod
  public void downloadAndInstall(PluginCall call) {
    String url = call.getString("url");
    String sha = call.getString("sha256");
    if (url == null || url.isEmpty()) {
      call.reject("url mancante");
      return;
    }
    try {
      DownloadManager dm = (DownloadManager) getContext()
        .getSystemService(Context.DOWNLOAD_SERVICE);
      File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
      if (dir == null) dir = getContext().getFilesDir();
      final File dest = new File(dir, "reaidingcompanion-update.apk");
      if (dest.exists()) dest.delete();
      DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
      req.setTitle("Aggiornamento ReAIding Companion");
      req.setDescription("Download dell'APK della nuova versione");
      req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE);
      req.setDestinationUri(Uri.fromFile(dest));
      final long id = dm.enqueue(req);
      state("downloading", "");
      track(dm, id, dest, sha, call);
    } catch (Exception e) {
      call.reject("download non avviato: " + e.getMessage());
    }
  }

  private void track(DownloadManager dm, final long id, final File dest,
                     final String sha, final PluginCall call) {
    stopPoller();
    poller = new Handler(Looper.getMainLooper());
    final int[] lastProgress = {-1};
    poller.postDelayed(new Runnable() {
      @Override
      public void run() {
        Cursor c = null;
        try {
          c = dm.query(new DownloadManager.Query().setFilterById(id));
          if (c == null || !c.moveToFirst()) {
            if (poller != null) poller.postDelayed(this, 400);
            return;
          }
          int status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
          int downloaded = c.getInt(c.getColumnIndexOrThrow(
            DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
          int total = c.getInt(c.getColumnIndexOrThrow(
            DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
          if (status == DownloadManager.STATUS_SUCCESSFUL) {
            stopPoller();
            try {
              verifyAndInstall(dest, sha, call);
            } catch (Exception e) {
              state("error", e.getMessage() == null ? "verifica non riuscita" : e.getMessage());
              call.reject("verifica SHA-256 non riuscita: " + e.getMessage());
            }
            return;
          }
          if (status == DownloadManager.STATUS_FAILED) {
            stopPoller();
            state("error", "download fallito");
            call.reject("download fallito");
            return;
          }
          int pct = total > 0 ? (int) (100L * downloaded / total) : 0;
          if (pct != lastProgress[0]) {
            lastProgress[0] = pct;
            JSObject p = new JSObject();
            p.put("progress", pct);
            notifyListeners("progress", p);
          }
          if (poller != null) poller.postDelayed(this, 400);
        } finally {
          if (c != null) c.close();
        }
      }
    }, 400);
  }

  private void verifyAndInstall(File dest, String expectedSha, PluginCall call) throws Exception {
    if (expectedSha != null && !expectedSha.trim().isEmpty()) {
      MessageDigest md = MessageDigest.getInstance("SHA-256");
      FileInputStream in = null;
      try {
        in = new FileInputStream(dest);
        byte[] buf = new byte[32768];
        int n;
        while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
      } finally {
        if (in != null) in.close();
      }
      StringBuilder sb = new StringBuilder();
      for (byte b : md.digest()) sb.append(String.format("%02x", b));
      if (!sb.toString().equalsIgnoreCase(expectedSha.trim())) {
        dest.delete();
        throw new IllegalStateException("SHA-256 non corrisponde");
      }
    }
    Uri uri = FileProvider.getUriForFile(getContext(),
      getContext().getPackageName() + ".fileprovider", dest);
    Intent i = new Intent(Intent.ACTION_VIEW);
    i.setDataAndType(uri, "application/vnd.android.package-archive");
    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
    getContext().startActivity(i);
    state("installing", "installer avviato");
    call.resolve();
  }

  private void state(String s, String message) {
    JSObject o = new JSObject();
    o.put("state", s);
    o.put("message", message == null ? "" : message);
    notifyListeners("state", o);
  }

  private void stopPoller() {
    if (poller != null) {
      poller.removeCallbacksAndMessages(null);
      poller = null;
    }
  }

  @Override
  protected void handleOnDestroy() {
    stopPoller();
    super.handleOnDestroy();
  }
}
