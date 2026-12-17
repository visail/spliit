package app.spliit.synthetic;

import android.content.*;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.*;

public class Image extends ContentProvider {
  public boolean onCreate() {
    return true;
  }

  public String getType(Uri u) {
    return "image/png";
  }

  public ParcelFileDescriptor openFile(Uri u, String m) throws FileNotFoundException {
    File f = new File(getContext().getCacheDir(), "fixture.png");
    try (FileOutputStream out = new FileOutputStream(f)) {
      Bitmap b = Bitmap.createBitmap(100, 200, Bitmap.Config.ARGB_8888);
      b.eraseColor(0xff00aa88);
      b.compress(Bitmap.CompressFormat.PNG, 100, out);
    } catch (IOException e) {
      throw new FileNotFoundException();
    }
    return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
  }

  public Cursor query(Uri u, String[] c, String s, String[] a, String sort) {
    return null;
  }

  public int update(Uri u, ContentValues v, String s, String[] a) {
    return 0;
  }

  public int delete(Uri u, String s, String[] a) {
    return 0;
  }

  public Uri insert(Uri u, ContentValues v) {
    return null;
  }
}
