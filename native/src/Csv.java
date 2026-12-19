package top.visail.flat;

import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.*;
import android.provider.OpenableColumns;
import java.io.*;
import java.util.UUID;

public final class Csv extends ContentProvider {
  private static Uri current;
  private static byte[] data;
  private static long expires;

  static synchronized void clear(Context c) {
    if (current != null) c.revokeUriPermission(current, Intent.FLAG_GRANT_READ_URI_PERMISSION);
    current = null;
    data = null;
  }

  static synchronized Intent share(Context c, String csv) {
    clear(c);
    data = csv.getBytes(java.nio.charset.StandardCharsets.UTF_8);
    Uri uri =
        Uri.parse("content://" + c.getPackageName() + ".csv/" + UUID.randomUUID() + "/ledger.csv");
    current = uri;
    expires = SystemClock.elapsedRealtime() + 120000;
    Context app = c.getApplicationContext();
    new Handler(Looper.getMainLooper())
        .postDelayed(
            () -> {
              synchronized (Csv.class) {
                if (uri.equals(current)) clear(app);
              }
            },
            120000);
    Intent i =
        new Intent(Intent.ACTION_SEND).setType("text/csv").putExtra(Intent.EXTRA_STREAM, uri);
    i.setClipData(ClipData.newRawUri("ledger.csv", uri));
    return i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
  }

  private static synchronized byte[] bytes(Uri u) {
    if (!u.equals(current) || SystemClock.elapsedRealtime() >= expires)
      throw new SecurityException();
    return data;
  }

  public boolean onCreate() {
    return true;
  }

  public String getType(Uri u) {
    return "text/csv";
  }

  public Cursor query(Uri u, String[] projection, String s, String[] a, String sort) {
    byte[] b = bytes(u);
    String[] cols =
        projection == null
            ? new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}
            : projection;
    MatrixCursor m = new MatrixCursor(cols);
    MatrixCursor.RowBuilder r = m.newRow();
    for (String col : cols)
      r.add(
          OpenableColumns.DISPLAY_NAME.equals(col)
              ? "ledger.csv"
              : OpenableColumns.SIZE.equals(col) ? Integer.valueOf(b.length) : null);
    return m;
  }

  public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
    if (!mode.equals("r")) throw new FileNotFoundException();
    return openPipeHelper(
        u,
        "text/csv",
        null,
        bytes(u),
        (fd, uri, type, opts, b) -> {
          try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(fd)) {
            out.write(b);
          } catch (IOException ignored) {
          }
        });
  }

  public Uri insert(Uri u, ContentValues v) {
    throw new UnsupportedOperationException();
  }

  public int delete(Uri u, String s, String[] a) {
    throw new UnsupportedOperationException();
  }

  public int update(Uri u, ContentValues v, String s, String[] a) {
    throw new UnsupportedOperationException();
  }
}
