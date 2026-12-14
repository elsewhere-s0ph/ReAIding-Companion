package studio.littleelsewhere.reaidingcompanion;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;

@CapacitorPlugin(name = "ShareReceiver")
public class ShareReceiverPlugin extends Plugin {

  private JSObject pending;

  @Override
  public void load() {
    // Avvio a freddo da condivisione o apertura EPUB: l'intent è quello di onCreate.
    Intent launch = MainActivity.launchIntent;
    MainActivity.launchIntent = null;
    if (launch != null) handleIntent(launch);
  }

  @Override
  protected void handleOnNewIntent(Intent intent) {
    super.handleOnNewIntent(intent);
    if (intent != null) handleIntent(intent);
  }

  private void handleIntent(Intent intent) {
    String action = intent.getAction();
    if (Intent.ACTION_SEND.equals(action)) {
      Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
      if (uri != null) pending = readUri(uri, "send");
    } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
      ArrayList<Uri> uris = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
      if (uris != null && !uris.isEmpty()) pending = readUri(uris.get(0), "send");
    } else if (Intent.ACTION_VIEW.equals(action)) {
      Uri uri = intent.getData();
      // Come per ACTION_SEND: legge subito il file in base64, così il JS lo tratta
      // come un libro condiviso qualunque sia l'azione di avvio.
      if (uri != null) pending = readUri(uri, "view");
    }
  }

  // Il JS chiama takePendingShare() all'avvio e dopo ogni resume:
  // risposta { none: true }, oppure { kind: "send" o "view", name, type, base64 }.
  @PluginMethod
  public void takePendingShare(PluginCall call) {
    JSObject out = new JSObject();
    if (pending == null) {
      out.put("none", true);
    } else {
      out = pending;
      pending = null;
    }
    call.resolve(out);
  }

  private JSObject readUri(Uri uri, String kind) {
    try {
      Context ctx = getContext();
      ContentResolver cr = ctx.getContentResolver();
      String name = "libro.epub";
      String type = cr.getType(uri);
      if (type == null || type.isEmpty()) type = "application/epub+zip";
      Cursor c = null;
      try {
        c = cr.query(uri, null, null, null, null);
        if (c != null && c.moveToFirst()) {
          int i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
          if (i >= 0 && c.getString(i) != null) name = c.getString(i);
        }
      } finally {
        if (c != null) c.close();
      }
      ByteArrayOutputStream bos = new ByteArrayOutputStream();
      InputStream in = null;
      try {
        in = cr.openInputStream(uri);
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
      } finally {
        if (in != null) in.close();
      }
      JSObject o = new JSObject();
      o.put("kind", kind);
      o.put("name", name);
      o.put("type", type);
      o.put("base64", Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP));
      return o;
    } catch (Exception e) {
      return null;
    }
  }
}
