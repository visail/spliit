package top.visail.flat;

import android.app.*;
import android.app.job.*;
import android.content.*;
import java.util.*;
import org.json.*;

public final class Alerts extends JobService {
  static final int ID = 715;
  static final String OPEN = "top.visail.flat.INBOX", CHANNEL = "settlement";

  static boolean enabled(Api api) {
    return api.prefs.getBoolean("alerts", false)
        && api.signed()
        && !api.prefs.getBoolean("logoutPending", false);
  }

  static synchronized void off(Context c, Api api) {
    api.prefs.edit().remove("alerts").remove("alertSeen").commit();
    c.getSystemService(NotificationManager.class).cancel(ID);
    c.getSystemService(JobScheduler.class).cancel(ID);
  }

  static void enable(Context c, Api a) {
    NotificationManager m = c.getSystemService(NotificationManager.class);
    NotificationChannel ch =
        new NotificationChannel(CHANNEL, "结算提醒", NotificationManager.IMPORTANCE_DEFAULT);
    ch.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
    m.createNotificationChannel(ch);
    if (!m.areNotificationsEnabled() || m.getNotificationChannel(CHANNEL).getImportance() == 0)
      return;
    a.prefs.edit().putBoolean("alerts", true).commit();
    schedule(c);
  }

  static void schedule(Context c) {
    JobScheduler js = c.getSystemService(JobScheduler.class);
    if (js.getPendingJob(ID) == null)
      js.schedule(
          new JobInfo.Builder(ID, new ComponentName(c, Alerts.class))
              .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
              .setPeriodic(30 * 60 * 1000L)
              .build());
  }

  static synchronized void update(Context c, Api a, JSONObject x) {
    if (!enabled(a)) return;
    NotificationManager m = c.getSystemService(NotificationManager.class);
    if (!m.areNotificationsEnabled()) {
      off(c, a);
      return;
    }
    JSONArray groups = x.optJSONArray("groups");
    Set<String> seen = a.prefs.getStringSet("alertSeen", Collections.emptySet()),
        next = new HashSet<>();
    boolean unread = false, fresh = false;
    for (int j = 0; j < groups.length(); j++) {
      JSONObject g = groups.optJSONObject(j);
      if (g.isNull("latest")) continue;
      String id = g.optString("latest");
      next.add(id);
      if (g.optInt("unread") > 0) {
        unread = true;
        if (!seen.contains(id)) fresh = true;
      }
    }
    if (!unread) m.cancel(ID);
    if (fresh) {
      PendingIntent open =
          PendingIntent.getActivity(
              c,
              ID,
              new Intent(c, Main.class).setAction(OPEN),
              PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
      Notification n =
          new Notification.Builder(c, CHANNEL)
              .setSmallIcon(android.R.drawable.ic_dialog_info)
              .setVisibility(Notification.VISIBILITY_SECRET)
              .setContentTitle("合租账本")
              .setContentText("有新的结算通知，请打开核对")
              .setAutoCancel(true)
              .setContentIntent(open)
              .build();
      try {
        m.notify(ID, n);
      } catch (SecurityException e) {
        off(c, a);
        return;
      }
    }
    a.prefs.edit().putStringSet("alertSeen", next).apply();
  }

  private volatile JobParameters running;

  public boolean onStartJob(JobParameters params) {
    Api api = new Api(this, true);
    if (!enabled(api)) return false;
    running = params;
    String iv = api.prefs.getString("iv", "");
    new Thread(
            () -> {
              JSONObject result = null;
              boolean expired = false;
              try {
                result = api.request("mobileHome", Api.obj());
              } catch (Api.Refused e) {
                expired = e.code == 401;
              } catch (Exception ignored) {
              }
              boolean invalid = expired;
              JSONObject x = result;
              getMainExecutor()
                  .execute(
                      () -> {
                        if (running != params) return;
                        running = null;
                        if (!api.signed() || (invalid && iv.equals(api.prefs.getString("iv", ""))))
                          off(this, api);
                        else if (x != null && iv.equals(api.prefs.getString("iv", "")))
                          update(this, api, x);
                        jobFinished(params, false);
                      });
            })
        .start();
    return true;
  }

  public boolean onStopJob(JobParameters p) {
    running = null;
    return false;
  }
}
