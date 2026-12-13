package studio.littleelsewhere.reaidingcompanion;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import java.net.HttpURLConnection;
import java.net.URL;

// Ogni 12 ore legge il tag dell'ultima release dal REDIRECT di
// github.com/elsewhere-s0ph/ReAIding-Companion/releases/latest (niente API GitHub,
// niente rate limit) e, se più recente, manda una notifica.
public class UpdateCheckWorker extends Worker {

  private static final String RELEASES_LATEST = "https://github.com/elsewhere-s0ph/ReAIding-Companion/releases/latest";
  private static final String CHANNEL = "reaidingcompanion_update";

  public UpdateCheckWorker(@NonNull Context context, @NonNull WorkerParameters params) {
    super(context, params);
  }

  @NonNull
  @Override
  public Result doWork() {
    try {
      String tag = latestTag();
      if (tag != null && isNewer(tag, currentVersion())) notifyUpdate(tag);
    } catch (Exception ignored) {
      // Offline o GitHub irraggiungibile: si riprova al prossimo giro.
    }
    return Result.success();
  }

  private String latestTag() throws Exception {
    HttpURLConnection c = (HttpURLConnection) new URL(RELEASES_LATEST).openConnection();
    c.setInstanceFollowRedirects(false);
    c.setConnectTimeout(10000);
    c.setReadTimeout(10000);
    int code = c.getResponseCode();
    if (code < 300 || code >= 400) return null;
    String loc = c.getHeaderField("Location");
    if (loc == null) return null;
    int i = loc.lastIndexOf("/tag/");
    return i >= 0 ? loc.substring(i + 5) : null;
  }

  private String currentVersion() {
    try {
      return getApplicationContext().getPackageManager()
        .getPackageInfo(getApplicationContext().getPackageName(), 0).versionName;
    } catch (PackageManager.NameNotFoundException e) {
      return "0.0.0";
    }
  }

  static boolean isNewer(String tag, String current) {
    String[] a = tag.replaceFirst("^v", "").split("\\.");
    String[] b = current.split("\\.");
    for (int i = 0; i < 3; i++) {
      int x = i < a.length ? parseInt(a[i]) : 0;
      int y = i < b.length ? parseInt(b[i]) : 0;
      if (x != y) return x > y;
    }
    return false;
  }

  private static int parseInt(String s) {
    try { return Integer.parseInt(s.trim()); } catch (Exception e) { return 0; }
  }

  private void notifyUpdate(String tag) {
    Context ctx = getApplicationContext();
    NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
    if (nm == null) return;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      NotificationChannel ch = new NotificationChannel(CHANNEL,
        "Aggiornamenti di ReAIding Companion", NotificationManager.IMPORTANCE_LOW);
      nm.createNotificationChannel(ch);
    }
    Intent intent = new Intent(ctx, MainActivity.class);
    intent.putExtra("co_open_update", true);
    intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent pi = PendingIntent.getActivity(ctx, 1, intent,
      PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_update)
      .setContentTitle("ReAIding Companion " + tag + " è disponibile")
      .setContentText("Apri l'app per scaricare e installare l'aggiornamento.")
      .setAutoCancel(true)
      .setContentIntent(pi);
    nm.notify(1001, b.build());
  }
}
