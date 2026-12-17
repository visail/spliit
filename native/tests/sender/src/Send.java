package app.spliit.synthetic;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.os.Bundle;

public class Send extends Activity {
  public void onCreate(Bundle state) {
    super.onCreate(state);
    Uri u = Uri.parse("content://app.spliit.synthetic.image/fixture.png");
    Intent send = new Intent(Intent.ACTION_SEND).setType("image/png").setPackage("top.visail.flat.qa");
    send.putExtra(Intent.EXTRA_STREAM, u);
    send.setClipData(ClipData.newUri(getContentResolver(), "test", u));
    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    startActivity(send);
    finish();
  }
}
