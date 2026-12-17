package top.visail.flat;

import android.graphics.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.net.*;
import org.json.*;

final class Flavor {
  static final String ORIGIN = "https://127.0.0.1:3443";

  static void event(Main m, String text) {
    try (FileWriter f = new FileWriter(new File(m.getFilesDir(), "events"), true)) {
      f.write(text + "\n");
    } catch (Exception e) {
    }
  }

  static void snap(Main m, String file) throws Exception {
    Bitmap b = Bitmap.createBitmap(m.root.getWidth(), m.root.getHeight(), Bitmap.Config.ARGB_8888);
    m.root.draw(new Canvas(b));
    try (FileOutputStream o = m.openFileOutput(file + ".png", 0)) {
      b.compress(Bitmap.CompressFormat.PNG, 100, o);
    }
    b.recycle();
    event(m, file + " captured");
  }

  static boolean tap(View v, String s) {
    if (v instanceof TextView && ((TextView) v).getText().toString().equals(s))
      return v.performClick();
    if (v instanceof ViewGroup) {
      ViewGroup p = (ViewGroup) v;
      for (int i = 0; i < p.getChildCount(); i++) if (tap(p.getChildAt(i), s)) return true;
    }
    return false;
  }

  static void next(Main m, int i) {
    m.api.prefs.edit().putInt("step", i).commit();
  }

  static void issue(Main m, int n) {
    if (n == 0) {
      event(m, "preview timeout");
      return;
    }
    if (m.dialog == null
        || !m.dialog.isShowing()
        || m.dialog.getWindow().getDecorView().getWidth() == 0) {
      m.timer.postDelayed(() -> issue(m, n - 1), 500);
      return;
    }
    try {
      View overlay = m.dialog.getWindow().getDecorView();
      Bitmap b =
          Bitmap.createBitmap(overlay.getWidth(), overlay.getHeight(), Bitmap.Config.ARGB_8888);
      overlay.draw(new Canvas(b));
      try (FileOutputStream o = m.openFileOutput("preview.png", 0)) {
        b.compress(Bitmap.CompressFormat.PNG, 100, o);
      }
      b.recycle();
    } catch (Exception ignored) {
    }
    m.dialog.getButton(-1).performClick();
  }

  static void ready(Main m, String s) {
    if (m.busy) {
      m.timer.postDelayed(
          () -> {
            if (s.equals(m.screen)) ready(m, s);
          },
          800);
      return;
    }
    int step = m.api.prefs.getInt("step", 0);
    event(m, s + " " + step);
    try {
      if (s.equals("login") && step == 0) {
        m.api.prefs.edit().putInt("step", 1).commit();
        m.worker.execute(
            () -> {
              try (BufferedReader r =
                  new BufferedReader(
                      new InputStreamReader(new URL(ORIGIN + "/qa-login").openStream()))) {
                String pass = r.readLine();
                m.runOnUiThread(
                    () -> {
                      m.username.setText("云朵");
                      m.password.setText(pass);
                      m.sign.performClick();
                    });
              } catch (Exception e) {
                event(m, e.getClass().getSimpleName());
              }
            });
      }
      if (s.equals("home") && step == 1) {
        snap(m, "home");
        for (JSONObject g : m.groups()) if (g.optString("name").equals("春日公寓")) m.open(g, "统计");
      }
      if (s.equals("统计") && step == 1) {
        snap(m, "stats");
        if (new File(m.getFilesDir(), "batchTest").exists()) {
          next(m, 10);
          tap(m.root, "流水");
          tap(m.root, "结算");
          return;
        }
        tap(m.root, "＋ 记账");
      }
      if (s.equals("流水") && step == 10) {
        tap(m.root, "结算");
        return;
      }
      if (s.equals("结算") && step == 10) {
        next(m, 11);
        tap(m.root, "预览立即结算");
        issue(m, 60);
        return;
      }
      if (s.equals("结算") && step == 11) {
        snap(m, "batch");
        next(m, 12);
        tap(m.root, "确认本人账目");
        m.dialog.getButton(-1).performClick();
        return;
      }
      if (s.equals("结算") && step == 12) {
        event(
            m,
            "confirmed "
                + m.book
                    .optJSONArray("bills")
                    .optJSONObject(0)
                    .optJSONArray("confirmations")
                    .length());
        next(m, 13);
        m.onBackPressed();
        return;
      }
      if (s.equals("home") && step == 13) event(m, "back OK");
      if (s.equals("entry") && step == 1) {
        tap(m.root, "8");
        tap(m.root, "6");
        tap(m.root, ".");
        tap(m.root, "5");
        m.title.setText("周末采购");
        m.api.prefs.edit().putInt("step", 2).commit();
        m.timer.postDelayed(
            () -> {
              try {
                snap(m, "entry");
                tap(m.root, "完成");
                m.dialog.getButton(-1).performClick();
              } catch (Exception e) {
                event(m, e.getClass().getSimpleName());
              }
            },
            1300);
      }
      if (s.equals("流水") && step == 2) {
        event(m, "saved " + m.book.optJSONArray("rows").length());
        m.api.prefs.edit().putInt("step", 3).commit();
      }
      if (s.equals("guide")
          && m.image == null
          && step == 3
          && m.api.prefs.getInt("scans", 0) == 2) {
        event(m, "picker requested");
        tap(m.root, "从相册选择");
      }
      if (s.equals("guide") && m.image != null && m.api.prefs.getInt("scans", 0) == 2) {
        event(m, "picked image");
        tap(m.root, "取消");
        return;
      }
      if (s.equals("guide") && m.image != null) {
        event(m, "granted");
        tap(m.root, "同意发送并识别");
        m.dialog.getButton(-1).performClick();
      }
      if (s.equals("entry") && step >= 3) {
        event(m, m.draft.digest == null ? "manual" : "prefilled");
        int n = m.api.prefs.getInt("scans", 0) + 1;
        m.api.prefs.edit().putInt("scans", n).commit();
        if (n == 2) tap(m.root, "✦ 截图识别");
      }
    } catch (Exception e) {
      event(m, e.getClass().getSimpleName());
    }
  }
}
