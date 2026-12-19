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

  static boolean inspect(Main m, android.content.Intent i) {
    if (!new File(m.getFilesDir(), "csvTest").exists()) return false;
    m.worker.execute(
        () -> {
          try {
            event(m, "inspect");
            android.net.Uri u = i.getParcelableExtra(android.content.Intent.EXTRA_STREAM);
            InputStream in = m.getContentResolver().openInputStream(u);
            if (in.read() != 239 || in.read() != 187 || in.read() != 191) throw new IOException();
            event(m, "BOM OK");
            BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
            String header = r.readLine();
            r.readLine();
            String line = r.readLine();
            r.close();
            event(
                m,
                "header="
                    + header.contains("交易期间")
                    + " amount="
                    + line.contains("139.20")
                    + " title="
                    + line.contains("电费")
                    + " flags="
                    + i.getFlags());
            if (header.contains("交易期间")
                && line.contains("139.20")
                && line.contains("电费")
                && i.getFlags() == 1) {
              Csv.clear(m);
              try {
                m.getContentResolver().openInputStream(u);
                event(m, "unexpected read");
              } catch (Exception e) {
                event(m, "csv OK");
              }
            }
          } catch (Exception e) {
            event(m, e.getClass().getSimpleName());
          }
        });
    return true;
  }

  static void fields(View v, java.util.List<EditText> out) {
    if (v instanceof EditText) out.add((EditText) v);
    if (v instanceof ViewGroup) {
      ViewGroup g = (ViewGroup) v;
      for (int i = 0; i < g.getChildCount(); i++) fields(g.getChildAt(i), out);
    }
  }

  static void ready(Main m, String s) {
    if (m.busy || !m.scroll.isLaidOut() || m.scroll.getWidth() == 0 || m.scroll.getAlpha() < .95f) {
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
      boolean old = new File(m.getFilesDir(), "legacyTest").exists();
      if ((new File(m.getFilesDir(), "categoryTest").exists() || old) && step >= 1) {
        if (s.equals("home") && step == 1) {
          for (JSONObject g : m.groups())
            if (g.optString("name").equals(old ? "春日公寓" : "周末小厨房"))
              m.api
                  .prefs
                  .edit()
                  .putLong(m.recent + g.optString("g"), System.currentTimeMillis())
                  .commit();
          next(m, 60);
          event(m, "ready for share");
        } else if (s.equals("guide") && m.image != null && (step == 60 || step == 63)) {
          next(m, step + 1);
          tap(m.root, "同意发送并识别");
          m.dialog.getButton(-1).performClick();
        } else if (s.equals("entry") && step == 61) {
          if (old) {
            if (!m.draft.parent.isEmpty() || !m.draft.child.isEmpty() || m.draft.digest == null)
              throw new Exception();
            snap(m, "uncertain");
            tap(m.root, "完成");
            if (m.dialog != null && m.dialog.isShowing()) throw new Exception();
          } else {
            if (!m.draft.suggested || !m.draft.child.equals("家具")) throw new Exception();
            snap(m, "suggested");
            for (String k : new String[] {"房租/月租", "水电燃气/水费", "日用品/纸品", "家居/家具"}) {
              m.draft.scanCategory(k);
              if (!k.equals(m.draft.parent + "/" + m.draft.child)) throw new Exception();
            }
            event(m, "four categories OK");
          }
          next(m, 62);
          tap(m.root, "🧻\n日用品");
        } else if (s.equals("entry") && step == 62) {
          next(m, old ? 64 : 63);
          tap(m.root, "纸品");
        } else if (s.equals("entry") && step == 63) {
          if (!"日用品/纸品".equals(m.manualKind())) throw new Exception();
          event(m, "ready for repeat");
        } else if (s.equals("entry") && step == 64) {
          if (!"日用品/纸品".equals(m.manualKind()) || m.draft.suggested || m.draft.digest == null)
            throw new Exception();
          snap(m, "corrected");
          m.api.prefs.edit().putInt("before", m.book.getJSONArray("rows").length()).commit();
          next(m, 65);
          tap(m.root, "完成");
          m.dialog.getButton(-1).performClick();
        } else if (s.equals("流水") && step == 65) {
          JSONArray rows = m.book.getJSONArray("rows");
          if (rows.length() == m.api.prefs.getInt("before", 0) + 1)
            for (JSONObject r : m.items(rows))
              if (r.getInt("amount") == 3870 && r.getString("kind").equals("日用品/纸品"))
                event(m, "category saved OK");
        }
        return;
      }
      if (new File(m.getFilesDir(), "presetTest").exists() && step >= 1) {
        if (s.equals("home") && step == 1) {
          next(m, 40);
          for (JSONObject g : m.groups())
            if (g.optString("name").equals("春日公寓")) m.open(g, "entry");
        } else if (s.equals("entry") && step == 40) {
          m.title.setText("合成费用");
          m.memo.setText("保留备注");
          tap(m.root, "1");
          tap(m.root, "2");
          next(m, 41);
          tap(m.root, "常用分摊");
        } else if (s.equals("presets") && step == 41) {
          next(m, 42);
          tap(m.root, "＋ 按本笔份数新建");
        } else if (s.equals("editPreset") && step == 42) {
          java.util.List<EditText> inputs = new java.util.ArrayList<>();
          fields(m.page, inputs);
          inputs.get(0).setText("房租比例");
          inputs.get(1).setText("3");
          inputs.get(2).setText("7");
          next(m, 43);
          tap(m.root, "保存方案");
        } else if (s.equals("presets") && step == 43) {
          snap(m, "presets");
          next(m, 44);
          tap(m.root, "套用");
        } else if (s.equals("entry") && step == 44) {
          if (!m.draft.weights.containsValue(7)
              || !m.draft.weights.containsValue(3)
              || !m.draft.memo.equals("保留备注")
              || !m.draft.amount.equals("12")
              || !m.draft.title.equals("合成费用")) throw new Exception();
          snap(m, "applied");
          event(m, "3/7 applied; fields intact");
          next(m, 45);
          tap(m.root, "按比例 ▾");
          m.dialog.getButton(-3).performClick();
        } else if (s.equals("entry") && step == 45) {
          next(m, 46);
          tap(m.root, "完成");
          m.dialog.getButton(-1).performClick();
        } else if (s.equals("流水") && step == 46) {
          JSONObject r = m.book.getJSONArray("rows").getJSONObject(0);
          if (r.getInt("amount") == 1200
              && r.getInt("myShare") == 600
              && r.getString("memo").equals("保留备注")) {
            next(m, 47);
            m.open(m.group, "entry");
          }
        } else if (s.equals("entry") && step == 47) {
          next(m, 48);
          tap(m.root, "常用分摊");
        } else if (s.equals("presets") && step == 48) {
          next(m, 49);
          tap(m.root, "套用");
        } else if (s.equals("entry")
            && step == 49
            && m.draft.weights.containsValue(7)
            && m.draft.weights.containsValue(3)) event(m, "preset OK");
        return;
      }
      if (new File(m.getFilesDir(), "csvTest").exists() && step >= 1) {
        if (s.equals("home") && step == 1) {
          next(m, 30);
          for (JSONObject g : m.groups()) if (g.optString("name").equals("春日公寓")) m.open(g, "流水");
        } else if (s.equals("流水") && step == 30) {
          m.words.setText("薄荷");
          m.price.setText("139.20");
          next(m, 31);
          tap(m.root, "搜索");
        } else if (s.equals("流水") && step == 31) {
          next(m, 32);
          snap(m, "search");
          event(
              m,
              "share click " + tap(m.root, "分享对账 CSV") + " active=" + m.active + " busy=" + m.busy);
          m.dialog.getButton(-1).performClick();
        }
        return;
      }
      if (new File(m.getFilesDir(), "monthlyTest").exists() && step >= 1) {
        if (s.equals("home") && step == 1) {
          next(m, 20);
          tap(m.root, "固定账单");
        } else if (s.equals("monthly") && step == 20) {
          m.api.prefs.edit().putInt("base", m.book.optJSONArray("rows").length()).commit();
          next(m, 21);
          tap(m.root, "＋ 新建每月模板");
        } else if (s.equals("entry") && step == 21) {
          m.title.setText("月租示例");
          next(m, 22);
          tap(m.root, "保存模板");
          m.dialog.getButton(-1).performClick();
        } else if (s.equals("monthly") && step == 22) {
          if (m.book.optJSONArray("rows").length() != m.api.prefs.getInt("base", -1))
            throw new Exception();
          snap(m, "monthly");
          next(m, 23);
          tap(m.root, "核对草稿");
        } else if (s.equals("entry") && step == 23) {
          tap(m.root, "1");
          tap(m.root, "2");
          tap(m.root, "0");
          next(m, 24);
          m.timer.postDelayed(
              () -> {
                try {
                  snap(m, "review");
                  tap(m.root, "确认入账");
                  m.dialog.getButton(-1).performClick();
                } catch (Exception e) {
                  event(m, e.getClass().getSimpleName());
                }
              },
              1000);
        } else if (s.equals("流水") && step == 24) {
          JSONArray rows = m.book.optJSONArray("rows");
          if (rows.length() == m.api.prefs.getInt("base", -1) + 1
              && rows.optJSONObject(0).optInt("amount") == 12000) event(m, "monthly OK");
        }
        return;
      }
      if (s.equals("home") && step == 1) {
        snap(m, "home");
        for (JSONObject g : m.groups()) if (g.optString("name").equals("春日公寓")) m.open(g, "统计");
      }
      if (s.equals("统计") && step == 1) {
        snap(m, "stats");
        if (new File(m.getFilesDir(), "batchTest").exists()) {
          if (!new File(m.getFilesDir(), "jobTest").exists()) Alerts.enable(m, m.api);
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
        tap(m.root, "月度对账");
        return;
      }
      if (s.equals("结算") && step == 12) {
        if (!m.reports || m.book.getJSONArray("bills").length() < 2) throw new Exception();
        snap(m, "monthlyReport");
        next(m, 13);
        if (new File(m.getFilesDir(), "jobTest").exists()) {
          Alerts.enable(m, m.api);
          if (!m.moveTaskToBack(true)) throw new Exception();
          event(m, "background ready");
        } else m.onBackPressed();
        return;
      }
      if (s.equals("home") && step == 13) {
        for (android.service.notification.StatusBarNotification n :
            m.getSystemService(android.app.NotificationManager.class).getActiveNotifications())
          if (n.getId() == Alerts.ID
              && n.getNotification().visibility == android.app.Notification.VISIBILITY_SECRET) {
            event(m, "private Android alert OK");
            if (new File(m.getFilesDir(), "jobTest").exists()) {
              next(m, 14);
              n.getNotification().contentIntent.send();
              event(m, "system intent sent");
              return;
            }
          }
        next(m, 14);
        tap(m.root, "结算通知 · 1 未读");
        return;
      }
      if (s.equals("inbox") && step == 14) {
        snap(m, "inbox");
        next(m, 15);
        tap(m.root, "未读 · 查看结算");
        return;
      }
      if (s.equals("结算") && step == 15) {
        if (!m.focus.equals(m.book.optJSONArray("bills").getJSONObject(0).getString("period")))
          throw new Exception();
        snap(m, "noticeDetail");
        next(m, 16);
        tap(m.root, "确认本人账目");
        m.dialog.getButton(-1).performClick();
        return;
      }
      if (s.equals("结算") && step == 16) {
        if (m.book.optJSONArray("bills").getJSONObject(0).getJSONArray("confirmations").length()
            != 1) throw new Exception();
        next(m, 17);
        m.onBackPressed();
        return;
      }
      if (s.equals("结算") && step == 17) {
        next(m, 18);
        m.onBackPressed();
        return;
      }
      if (s.equals("home") && step == 18) {
        if (m.getSystemService(android.app.NotificationManager.class)
                .getActiveNotifications()
                .length
            == 0) event(m, "alert cleared OK");
        next(m, 19);
        tap(m.root, "结算通知");
        return;
      }
      if (s.equals("inbox") && step == 19) {
        next(m, 50);
        tap(m.root, "已读 · 查看结算");
        return;
      }
      if (s.equals("结算") && step == 50) {
        next(m, 51);
        tap(m.root, "我的");
        return;
      }
      if (s.equals("mine") && step == 51) {
        if (new File(m.getFilesDir(), "jobTest").exists()) {
          next(m, 53);
          tap(m.root, "关闭系统结算提醒");
          return;
        }
        next(m, 52);
        tap(m.root, "退出并撤销登录");
        return;
      }
      if (s.equals("mine") && step == 53) {
        if (!Alerts.enabled(m.api)
            && m.getSystemService(android.app.job.JobScheduler.class).getPendingJob(Alerts.ID)
                == null) event(m, "opt out OK");
        next(m, 52);
        tap(m.root, "退出并撤销登录");
        return;
      }
      if (s.equals("login")
          && step == 52
          && !m.api.signed()
          && !Alerts.enabled(m.api)
          && m.getSystemService(android.app.job.JobScheduler.class).getPendingJob(Alerts.ID)
              == null) {
        event(m, "logout job removed OK");
        event(m, "back OK");
        return;
      }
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
