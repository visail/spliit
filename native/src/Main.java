package top.visail.flat;

import static top.visail.flat.Api.obj;
import static top.visail.flat.Maths.*;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.net.Uri;
import android.os.*;
import android.text.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public class Main extends Activity {
  final int ink = 0xff292343,
      purple = 0xff6945d6,
      muted = 0xff716d88,
      snow = 0xfff3efff,
      white = -1;
  LinearLayout root, page;
  ScrollView scroll;
  Api api;
  JSONObject home, book, group;
  String screen = "", tab = "流水", recent = "", filter = "全部", query = "", sort = "最近打开";
  LocalDate from, to;
  boolean busy, active;
  ExecutorService worker = Executors.newSingleThreadExecutor();
  Handler timer = new Handler(Looper.getMainLooper());
  AlertDialog dialog;

  int dp(int n) {
    return Math.round(n * getResources().getDisplayMetrics().density);
  }

  GradientDrawable bg(int color, int r) {
    GradientDrawable d = new GradientDrawable();
    d.setColor(color);
    d.setCornerRadius(dp(r));
    return d;
  }

  <T extends View> T add(LinearLayout p, T v, int w, int h, int gap) {
    LinearLayout.LayoutParams l =
        new LinearLayout.LayoutParams(
            w == 0 ? 0 : w < 0 ? w : dp(w), h < 0 ? h : dp(h), w == 0 ? 1 : 0);
    l.setMargins(dp(2), dp(gap), dp(2), 0);
    p.addView(v, l);
    return v;
  }

  LinearLayout box(LinearLayout p, boolean row, int width, int gap) {
    LinearLayout x = new LinearLayout(this);
    x.setOrientation(row ? 0 : 1);
    x.setGravity(Gravity.CENTER_VERTICAL);
    return add(p, x, width, -2, gap);
  }

  LinearLayout row(LinearLayout p) {
    return box(p, true, -1, 3);
  }

  LinearLayout panel() {
    LinearLayout x = box(page, false, -1, 12);
    x.setBackground(bg(white, 19));
    x.setPadding(dp(13), dp(11), dp(13), dp(13));
    return x;
  }

  TextView txt(LinearLayout p, String s, int size, int c, int w) {
    TextView v = new TextView(this);
    v.setText(s);
    v.setTextSize(size);
    v.setTextColor(c);
    v.setIncludeFontPadding(false);
    v.setPadding(0, dp(3), 0, dp(3));
    if (size >= 17) v.setTypeface(Typeface.DEFAULT_BOLD);
    return add(p, v, w, -2, 2);
  }

  void hint(LinearLayout p, String s) {
    txt(p, s, 13, muted, -1);
  }

  void click(View v, Runnable r) {
    v.setOnClickListener(
        z -> {
          if (!busy) r.run();
          else toast("同步中，请稍候");
        });
  }

  TextView btn(LinearLayout p, String s, boolean on, Runnable r) {
    TextView t = txt(p, s, 14, on ? white : purple, p.getOrientation() == 0 ? 0 : -1);
    t.setGravity(17);
    t.setMinHeight(dp(42));
    t.setBackground(bg(on ? purple : snow, 13));
    click(t, r);
    return t;
  }

  EditText edit(LinearLayout p, String h, String s) {
    EditText e = new EditText(this);
    e.setSingleLine();
    e.setTextSize(15);
    e.setTextColor(ink);
    e.setHintTextColor(muted);
    e.setText(s);
    e.setHint(h);
    e.setPadding(dp(12), 0, dp(12), 0);
    e.setBackground(bg(0xfffaf9ff, 12));
    e.setSaveEnabled(false);
    return add(p, e, p.getOrientation() == 0 ? 0 : -1, 43, 4);
  }

  void toast(String s) {
    Toast.makeText(this, s, Toast.LENGTH_LONG).show();
  }

  void start(String id) {
    if (dialog != null) dialog.dismiss();
    if (picker != null) picker.dismiss();
    root.setVisibility(View.VISIBLE);
    boolean changingTab =
        Arrays.asList("统计", "流水", "结算").contains(screen)
            && Arrays.asList("统计", "流水", "结算").contains(id);
    boolean animate = !id.equals(screen) && android.animation.ValueAnimator.areAnimatorsEnabled();
    screen = id;
    root.removeAllViews();
    scroll = new ScrollView(this);
    root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
    page = new LinearLayout(this);
    page.setOrientation(1);
    page.setPadding(dp(10), dp(18), dp(10), dp(24));
    scroll.addView(page);
    if (animate) {
      scroll.setAlpha(0f);
      scroll.setTranslationY(dp(6));
      scroll.animate().alpha(1).translationY(0).setDuration(changingTab ? 120 : 180).start();
    }
    root.postDelayed(
        () -> {
          if (id.equals(screen) && !isDestroyed()) Flavor.ready(this, id);
        },
        1000);
  }

  void nav() {
    LinearLayout n = row(root);
    n.setPadding(dp(8), dp(7), dp(8), dp(10));
    n.setBackgroundColor(white);
    btn(n, "账本", false, this::refresh);
    btn(n, "＋ 记账", true, () -> open(preferred(), "entry"));
    btn(n, "我的", false, this::mine);
  }

  void confirm(String title, String body, Runnable r) {
    dialog =
        new AlertDialog.Builder(this)
            .setTitle(title)
            .setMessage(body)
            .setNegativeButton("取消", null)
            .setPositiveButton(
                "确认",
                (d, i) -> {
                  if (!busy) r.run();
                })
            .show();
  }

  interface Job {
    JSONObject run() throws Exception;
  }

  interface Done {
    void accept(JSONObject x);
  }

  void run(Job j, Done ok, Runnable fail) {
    if (busy) return;
    busy = true;
    worker.execute(
        () -> {
          try {
            JSONObject result = j.run();
            runOnUiThread(
                () -> {
                  busy = false;
                  if (!isDestroyed()) ok.accept(result);
                  else clearImage();
                });
          } catch (Exception e) {
            runOnUiThread(
                () -> {
                  busy = false;
                  if (isDestroyed()) {
                    clearImage();
                    return;
                  }
                  if (e instanceof Api.Upgrade) {
                    wipe();
                    start("upgrade");
                    txt(page, "请先升级账本服务", 24, ink, -1);
                    hint(panel(), "当前地址未提供按需结算能力。请管理员升级 NAS 配套服务并核对反向代理。无需反复输入密码。");
                    btn(
                        page,
                        "重新检查",
                        true,
                        () -> {
                          if (api.signed()) refresh();
                          else login(false);
                        });
                    if (api.signed()) btn(page, "退出", false, this::logout);
                    return;
                  }
                  if (!api.signed()) {
                    login(false);
                    toast("请重新登录，检查账号、密码及网络");
                  } else {
                    toast(e instanceof Api.Refused ? "请求未通过，请检查权限及填写内容" : "网络或服务不可用，请重试");
                    fail.run();
                  }
                });
          }
        });
  }

  void call(String op, JSONObject data, Done ok) {
    run(() -> api.request(op, data), ok, this::refresh);
  }

  void wipe() {
    title = memo = username = password = null;
    sign = null;
    clearImage();
    book = group = home = null;
    query = "";
    if (dialog != null) dialog.dismiss();
    dialog = null;
    if (picker != null) picker.dismiss();
    picker = null;
    draft = null;
    filter = "全部";
    recent = "";
    sort = "最近打开";
  }

  EditText username, password;
  TextView sign;

  void login(boolean change) {
    wipe();
    start("login");
    txt(page, "合租账本", 29, ink, -1);
    hint(page, change ? "首次使用，请设置 12 至 128 位新密码" : "登录后查看分配给你的账本");
    LinearLayout p = panel();
    username = change ? null : edit(p, "账号", "");
    password = edit(p, change ? "新密码" : "密码", "");
    password.setInputType(129);
    password.setImportantForAutofill(2);
    sign =
        btn(
            p,
            change ? "修改并登录" : "登录",
            true,
            () -> {
              JSONObject body = obj("password", password.getText().toString());
              if (!change)
                try {
                  body.put("login", username.getText().toString().trim());
                } catch (Exception ignore) {
                }
              password.setText("");
              run(
                  () -> api.request(change ? "change" : "login", body),
                  x -> refresh(),
                  () -> login(change));
            });
    if (change) btn(page, "退出", false, this::logout);
  }

  void logout() {
    api.prefs.edit().putBoolean("logoutPending", true).commit();
    wipe();
    start("exit");
    hint(page, "正在撤销会话…");
    run(
        () -> api.request("logout", obj()),
        x -> login(false),
        () -> btn(page, "重试撤销会话", true, this::logout));
  }

  void refresh() {
    wipe();
    start("loading");
    hint(page, "正在同步账本…");
    run(
        () -> api.request("mobileHome", obj()),
        x -> {
          if (x.optBoolean("change")) {
            login(true);
            return;
          }
          home = x;
          recent = prefix(x);
          list();
        },
        () -> {
          start("offline");
          btn(page, "重新连接", true, this::refresh);
          btn(page, "退出", false, this::logout);
        });
  }

  ArrayList<JSONObject> items(JSONArray a) {
    ArrayList<JSONObject> l = new ArrayList<>();
    if (a != null) for (int i = 0; i < a.length(); i++) l.add(a.optJSONObject(i));
    return l;
  }

  String str(JSONObject o, String k) {
    return o.isNull(k) ? "" : o.optString(k);
  }

  ArrayList<JSONObject> groups() {
    ArrayList<JSONObject> a = items(home.optJSONArray("groups"));
    a.sort(
        (x, y) -> {
          int n =
              sort.equals("最近打开")
                  ? Long.compare(
                      api.prefs.getLong(recent + y.optString("g"), 0),
                      api.prefs.getLong(recent + x.optString("g"), 0))
                  : 0;
          return n != 0 ? n : str(y, "activity").compareTo(str(x, "activity"));
        });
    return a;
  }

  String prefix(JSONObject x) {
    return "opened."
        + UUID.nameUUIDFromBytes(
            x.optString("user").getBytes(java.nio.charset.StandardCharsets.UTF_8))
        + ".";
  }

  JSONObject preferred() {
    if (group != null) return group;
    String s = sort;
    sort = "最近打开";
    ArrayList<JSONObject> a = groups();
    sort = s;
    return a.isEmpty() ? null : a.get(0);
  }

  void mine() {
    start("mine");
    txt(page, "我的", 27, ink, -1);
    LinearLayout p = panel();
    txt(p, home.optString("user"), 21, ink, -1);
    hint(p, "已分配 " + groups().size() + " 本  ·  登录最长 30 天");
    btn(p, "截图记账指南", false, () -> open(preferred(), "guide"));
    btn(page, "退出并撤销登录", true, this::logout);
    nav();
  }

  void list() {
    start("home");
    group = book = null;
    draft = null;
    hint(page, "合租生活    /    " + home.optString("user"));
    LinearLayout head = row(page);
    txt(head, "我的账本", 28, ink, 0);
    TextView ai = txt(head, "  ✦ 截图记账  ", 14, white, -2);
    ai.setBackground(bg(purple, 20));
    ai.setMinimumHeight(dp(37));
    ai.setGravity(17);
    click(ai, () -> open(preferred(), "guide"));
    EditText q = edit(page, "⌕   搜索账本名称", "");
    LinearLayout options = row(page);
    for (String s : new String[] {"最近打开", "流水时间"})
      btn(
          options,
          s,
          sort.equals(s),
          () -> {
            sort = s;
            list();
          });
    ArrayList<View> cards = new ArrayList<>();
    ArrayList<JSONObject> gs = groups();
    for (JSONObject z : gs) {
      LinearLayout p = panel();
      cards.add(p);
      LinearLayout h = row(p);
      txt(h, z.optString("name"), 20, ink, 0);
      TextView aa = txt(h, "  AA  ", 13, purple, -2);
      aa.setBackground(bg(snow, 10));
      String a = str(z, "activity");
      hint(
          p,
          z.optInt("members")
              + " 位成员   ·   "
              + (a.isEmpty() ? z.optString("created") + " 创建" : a.substring(0, 10) + " 更新"));
      LinearLayout b = row(p);
      LinearLayout left = box(b, false, 0, 5);
      hint(left, "本人实付 · 累计");
      txt(left, "¥ " + money(z.optLong("paid")), 21, purple, -1);
      TextView stats = txt(b, "查看统计  › ", 14, purple, -2);
      stats.setMinHeight(dp(42));
      stats.setGravity(17);
      click(stats, () -> open(z, "统计"));
      click(p, () -> open(z, "流水"));
    }
    TextView empty = txt(page, gs.isEmpty() ? "暂无账本，请联系管理员分配" : "没有匹配的账本", 15, muted, -1);
    empty.setVisibility(gs.isEmpty() ? 0 : 8);
    q.addTextChangedListener(
        new TextWatcher() {
          public void afterTextChanged(Editable s) {
            int count = 0;
            for (int i = 0; i < gs.size(); i++) {
              boolean show = gs.get(i).optString("name").contains(s.toString().trim());
              cards.get(i).setVisibility(show ? 0 : 8);
              if (show) count++;
            }
            empty.setVisibility(count == 0 ? 0 : 8);
          }

          public void beforeTextChanged(CharSequence s, int a, int b, int c) {}

          public void onTextChanged(CharSequence s, int a, int b, int c) {}
        });
    nav();
  }

  String gid() {
    return group.optString("g");
  }

  String me() {
    return book.optJSONObject("me").optString("pid");
  }

  String name(String id) {
    for (JSONObject p : items(book.optJSONArray("people")))
      if (p.optString("pid").equals(id)) return p.optString("login");
    return "历史成员";
  }

  void open(JSONObject g, String target) {
    if (g == null) {
      clearImage();
      toast("暂无可用账本");
      return;
    }
    if (group != null
        && !gid().equals(g.optString("g"))
        && draft != null
        && !target.equals("guide")) clearImage();
    group = g;
    draft = null;
    from = today().withDayOfMonth(1);
    to = today();
    query = "";
    filter = "全部";
    call(
        "mobileBook",
        obj("g", gid()),
        x -> {
          book = x;
          api.prefs.edit().putLong(recent + gid(), System.currentTimeMillis()).apply();
          if (target.equals("entry")) {
            entry();
            return;
          }
          if (target.equals("guide")) {
            guide();
            return;
          }
          tab = target;
          detail();
        });
  }

  interface Pick {
    void choose(int i);
  }

  void pick(String title, List<String> names, Pick f) {
    dialog =
        new AlertDialog.Builder(this)
            .setTitle(title)
            .setItems(
                names.toArray(new String[0]),
                (d, i) -> {
                  if (!busy) f.choose(i);
                })
            .show();
  }

  void heading(String dest) {
    LinearLayout top = row(page);
    TextView back = txt(top, "‹  ", 25, purple, -2);
    click(back, this::refresh);
    TextView title = txt(top, group.optString("name") + "  ▾", 21, ink, 0);
    click(
        title,
        () -> {
          ArrayList<JSONObject> a = groups();
          List<String> names = new ArrayList<>();
          for (JSONObject g : a) names.add(g.optString("name"));
          pick("切换账本，清空未保存表单", names, i -> open(a.get(i), dest));
        });
  }

  interface DateDone {
    void set(LocalDate d);
  }

  DatePickerDialog picker;

  void date(LocalDate d, DateDone f) {
    picker =
        new DatePickerDialog(
            this,
            (v, y, m, a) -> {
              if (home != null && !busy) f.set(LocalDate.of(y, m + 1, a));
            },
            d.getYear(),
            d.getMonthValue() - 1,
            d.getDayOfMonth());
    picker.show();
  }

  void detail() {
    start(tab);
    heading(tab);
    StringJoiner members = new StringJoiner("、");
    for (JSONObject p : items(book.optJSONArray("people")))
      if (p.optBoolean("active")) members.add(p.optString("login"));
    hint(page, "AA   ·   " + members);
    LinearLayout tabs = row(page);
    for (String s : new String[] {"流水", "结算", "统计"})
      btn(
          tabs,
          s,
          s.equals(tab),
          () -> {
            if (s.equals(tab)) return;
            if (!android.animation.ValueAnimator.areAnimatorsEnabled()) {
              tab = s;
              detail();
              return;
            }
            ScrollView previous = scroll;
            previous.animate().cancel();
            previous
                .animate()
                .alpha(0)
                .setDuration(70)
                .withEndAction(
                    () -> {
                      if (previous != scroll || book == null || busy) {
                        previous.setAlpha(1);
                        return;
                      }
                      tab = s;
                      detail();
                    })
                .start();
          });
    if (tab.equals("结算")) bills();
    else {
      LinearLayout dates = row(page);
      btn(
          dates,
          "本月",
          false,
          () -> {
            to = today();
            from = to.withDayOfMonth(1);
            detail();
          });
      btn(
          dates,
          "上月",
          false,
          () -> {
            to = today().withDayOfMonth(1).minusDays(1);
            from = to.withDayOfMonth(1);
            detail();
          });
      btn(
          dates,
          "自定义",
          false,
          () ->
              date(
                  from,
                  a ->
                      date(
                          to,
                          b -> {
                            if (b.isBefore(a)) {
                              toast("结束日不能早于开始日");
                              return;
                            }
                            from = a;
                            to = b;
                            detail();
                          })));
      hint(page, from + "  —  " + to + "    北京时间");
      flows();
    }
    nav();
  }

  ArrayList<String> keys(JSONObject x) {
    ArrayList<String> a = new ArrayList<>();
    x.keys().forEachRemaining(a::add);
    return a;
  }

  JSONObject cats() {
    return home.optJSONObject("categories");
  }

  void flows() {
    boolean stats = tab.equals("统计");
    Stats s = new Stats(from, to);
    if (!stats) {
      LinearLayout h = row(page);
      EditText q = edit(h, "搜索说明或备注", query);
      btn(
          h,
          "搜索",
          false,
          () -> {
            query = q.getText().toString();
            detail();
          });
      btn(
          h,
          filter,
          false,
          () -> {
            ArrayList<String> k = keys(cats());
            k.add("未分类");
            k.add(0, "全部");
            pick(
                "分类",
                k,
                i -> {
                  filter = k.get(i);
                  detail();
                });
          });
    }
    int n = 0;
    ArrayList<JSONObject> rows = items(book.optJSONArray("rows"));
    rows.sort((x, y) -> y.optString("day").compareTo(x.optString("day")));
    for (JSONObject e : rows) {
      String day = e.optString("day"),
          kind = str(e, "kind"),
          memo = str(e, "memo"),
          title = e.optString("title"),
          payer = e.optString("payer");
      long amount = e.optLong("amount");
      if (kind.isEmpty()) kind = "未分类";
      String parent = kind.split("/")[0];
      if (day.compareTo(from.toString()) < 0 || day.compareTo(to.toString()) > 0) continue;
      if (!stats
          && (!(title + memo).contains(query) || !filter.equals("全部") && !filter.equals(parent)))
        continue;
      s.add(day, parent, amount, me().equals(payer), e.optLong("myShare"));
      n++;
      if (!stats && n <= limit) {
        LinearLayout p = panel(), h = row(p);
        txt(h, title, 17, ink, 0);
        txt(h, "¥ " + money(amount), 17, purple, -2);
        hint(p, day + "   " + name(payer) + " 付  ·  " + kind);
        if (!memo.isEmpty()) hint(p, memo);
        hint(
            p,
            "本人应摊 ¥"
                + money(e.optLong("myShare"))
                + "   结算期 "
                + e.optString("period")
                + " · "
                + e.optString("state"));
      }
    }
    if (n == 0) {
      hint(panel(), "暂无符合条件的支出");
      return;
    }
    if (!stats) {
      if (n > limit)
        btn(
            page,
            "继续加载",
            false,
            () -> {
              limit += 40;
              detail();
            });
      return;
    }
    LinearLayout p = panel();
    hint(p, "账本净支出  ·  " + n + " 笔");
    txt(p, "¥ " + money(s.total), 29, purple, -1);
    LinearLayout nums = row(p);
    metric(nums, "本人实付", s.paid);
    metric(nums, "本人应摊", s.share);
    metric(nums, "日均支出", s.average());
    hint(p, "日均包含区间内全部 " + s.days() + " 天，已扣冲销");
    LinearLayout trend = panel();
    txt(trend, "支出趋势", 18, ink, -1);
    long max = 1;
    for (long v : s.daily.values()) max = Math.max(max, Math.abs(v));
    final float scale = max;
    add(
        trend,
        new View(this) {
          protected void onDraw(Canvas c) {
            Paint a = new Paint(1);
            float w = getWidth(), h = getHeight(), x = 0, y = 0;
            int i = 0;
            a.setColor(snow);
            for (int j = 0; j < 4; j++) c.drawRect(0, h * j / 4, w, h * j / 4 + dp(1), a);
            for (long v : s.daily.values()) {
              float nx = dp(6) + (w - dp(12)) * i / Math.max(1, s.daily.size() - 1),
                  ny = h * (.5f - .42f * v / scale);
              a.setColor(purple);
              a.setStrokeWidth(dp(2));
              if (i++ > 0) c.drawLine(x, y, nx, ny, a);
              c.drawCircle(nx, ny, dp(4), a);
              x = nx;
              y = ny;
            }
          }
        },
        -1,
        88,
        8);
    hint(trend, "仅连接有流水的日期  ·  中线为零");
    click(
        trend,
        () -> {
          StringBuilder t = new StringBuilder();
          s.daily.forEach((d, v) -> t.append(d + "   ¥" + money(v) + "\n"));
          new AlertDialog.Builder(this).setMessage(t).show();
        });
    LinearLayout kinds = panel();
    txt(kinds, "分类分布", 18, ink, -1);
    long abs = 0;
    for (long v : s.kinds.values()) abs += Math.abs(v);
    int i = 0;
    for (String k : s.kinds.keySet()) {
      long v = s.kinds.get(k);
      LinearLayout r = row(kinds);
      txt(r, k, 14, ink, 0);
      txt(r, "¥ " + money(v), 14, ink, -2);
      LinearLayout bar = row(kinds);
      bar.setBackground(bg(snow, 5));
      View fill = new View(this);
      fill.setBackground(bg(new int[] {purple, 0xfffc9868, 0xff44b99b, 0xffa88af6}[i++ % 4], 5));
      bar.setWeightSum(1);
      bar.addView(
          fill, new LinearLayout.LayoutParams(0, dp(6), Math.abs((float) v) / Math.max(1, abs)));
    }
    hint(kinds, "条长按分类净额绝对值计算");
  }

  int limit = 40;

  void metric(LinearLayout p, String label, long v) {
    LinearLayout x = box(p, false, 0, 4);
    hint(x, label);
    txt(x, money(v), 16, ink, -1);
  }

  void preview() {
    final String g = gid();
    call(
        "preview",
        obj("g", g),
        x -> {
          if (x.optInt("count") == 0) {
            toast("暂无待结算流水");
            return;
          }
          StringBuilder text =
              new StringBuilder(
                  x.optString("first")
                      + " 至 "
                      + x.optString("last")
                      + " · "
                      + x.optInt("count")
                      + " 笔\n");
          JSONObject amounts = x.optJSONObject("balances");
          for (String id : keys(amounts)) {
            JSONObject v = amounts.optJSONObject(id);
            text.append(
                name(id)
                    + " 实付 "
                    + money(v.optLong("paid"))
                    + " 应摊 "
                    + money(v.optLong("paidFor"))
                    + " 净额 "
                    + money(v.optLong("total"))
                    + "\n");
          }
          for (JSONObject t : items(x.optJSONArray("plan")))
            text.append(
                name(t.optString("from"))
                    + " → "
                    + name(t.optString("to"))
                    + " ¥"
                    + money(t.optLong("amount"))
                    + "\n");
          text.append("仅冻结上述流水，不自动转款。所有参与人需本人确认。");
          confirm(
              "发起立即结算？",
              text.toString(),
              () ->
                  call(
                      "issue",
                      obj("g", g, "token", x.optString("token")),
                      r -> {
                        if (r.optBoolean("stale")) toast("流水已变化，请重新预览并确认");
                        open(group, "结算");
                      }));
        });
  }

  void bills() {
    btn(page, "预览立即结算", true, this::preview);
    hint(page, "月报只对账。可合并多个月份，已在结算中的流水自动排除。");
    btn(page, "刷新结算状态", false, () -> open(group, "结算"));
    if (book.optJSONArray("bills").length() == 0) hint(panel(), "暂无已出月结单");
    for (JSONObject b : items(book.optJSONArray("bills"))) {
      String period = b.optString("period");
      LinearLayout p = panel();
      String mode = b.optString("mode");
      String label =
          mode.equals("batch")
              ? "结算批次 · " + period.substring(1, 9)
              : period + (mode.equals("report") ? " 月报" : " 旧制月结");
      txt(p, label, 19, ink, -1);
      hint(
          p,
          b.optString("state")
              + " · "
              + b.optJSONObject("snapshot").optJSONArray("rows").length()
              + " 笔");
      if (mode.equals("batch")) {
        JSONObject frozen = b.optJSONObject("snapshot");
        List<String> dates = new ArrayList<>();
        for (JSONObject tx : items(frozen.optJSONArray("rows"))) dates.add(tx.optString("day"));
        if (!dates.isEmpty())
          hint(
              p,
              name(frozen.optString("actor"))
                  + " 发起 · "
                  + Collections.min(dates)
                  + " 至 "
                  + Collections.max(dates));
      }
      JSONObject balances = b.optJSONObject("snapshot").optJSONObject("balances");
      for (String id : keys(balances)) {
        JSONObject v = balances.optJSONObject(id);
        hint(
            p,
            name(id)
                + " 实付 "
                + money(v.optLong("paid"))
                + " 应摊 "
                + money(v.optLong("paidFor"))
                + " 净额 "
                + money(v.optLong("total")));
      }

      for (JSONObject t : items(book.optJSONArray("payments"))) {
        if (!period.equals(t.optString("period"))) continue;
        String a = t.optString("debtor"),
            z = t.optString("creditor"),
            line = name(a) + " → " + name(z) + "   ¥" + money(t.optLong("cents"));
        boolean sent = !t.isNull("sent"), received = !t.isNull("received");

        txt(p, line, 16, ink, -1);
        hint(p, received ? "到账 " + str(t, "received") : sent ? "已转 " + str(t, "sent") : "等待付款");
        if (!received && me().equals(sent ? z : a)) {
          String action = sent ? "确认到账" : "标记已转";
          btn(
              p,
              action,
              true,
              () ->
                  confirm(
                      action,
                      line + "\n仅记录状态，请自行核实实际转账。",
                      () ->
                          call(
                              sent ? "received" : "sent",
                              obj("g", gid(), "id", t.optString("id")),
                              x -> open(group, "结算"))));
        }
      }
      JSONArray waiting = b.optJSONArray("waiting");
      if (waiting != null && waiting.length() > 0) {
        StringJoiner names = new StringJoiner("、");
        boolean mine = false;
        for (int i = 0; i < waiting.length(); i++) {
          String pid = waiting.optString(i);
          names.add(name(pid));
          mine |= pid.equals(me());
        }
        hint(p, "待本人确认 · " + names);
        if (mine)
          btn(
              p,
              "确认本人账目",
              false,
              () ->
                  confirm(
                      "核对无误？",
                      "只确认本人的账目，转账与到账仍需单独登记。",
                      () ->
                          call("ack", obj("g", gid(), "period", period), r -> open(group, "结算"))));
      }
    }
  }

  class Draft {
    String key = UUID.randomUUID().toString(),
        parent = "餐饮",
        child = "买菜",
        payer = me(),
        amount = "",
        title = "",
        memo = "",
        digest = null;
    LocalDate day = today();
    Map<String, Integer> weights = new LinkedHashMap<>();

    Draft() {
      for (JSONObject p : items(book.optJSONArray("people")))
        if (p.optBoolean("active")) weights.put(p.optString("pid"), 1);
    }

    String split() {
      StringJoiner j = new StringJoiner(" / ");
      for (String id : weights.keySet()) j.add(name(id) + " " + weights.get(id));
      return j.toString();
    }
  }

  Draft draft;
  EditText title, memo;

  void sync() {
    draft.title = title.getText().toString();
    draft.memo = memo.getText().toString();
  }

  void ratio() {
    LinearLayout p = new LinearLayout(this);
    p.setOrientation(1);
    ArrayList<EditText> inputs = new ArrayList<>();
    for (String id : draft.weights.keySet()) {
      LinearLayout r = row(p);
      txt(r, name(id), 14, ink, 0);
      EditText e = edit(r, "份数", draft.weights.get(id) + "");
      e.setInputType(2);
      inputs.add(e);
    }
    ScrollView sv = new ScrollView(this);
    sv.addView(p);
    dialog =
        new AlertDialog.Builder(this)
            .setTitle("分摊份数 · 0 不参与")
            .setView(sv)
            .setNegativeButton("取消", null)
            .setNeutralButton(
                "均分",
                (d, i) -> {
                  draft.weights.replaceAll((k, v) -> 1);
                  entry();
                })
            .setPositiveButton(
                "应用",
                (d, i) -> {
                  try {
                    int j = 0;
                    Map<String, Integer> w = new LinkedHashMap<>();
                    for (String id : draft.weights.keySet()) {
                      int n = Integer.parseInt(inputs.get(j++).getText().toString());
                      if (n < 0 || n > 1000000) throw new Exception();
                      w.put(id, n);
                    }
                    if (Collections.max(w.values()) == 0) throw new Exception();
                    draft.weights = w;
                    entry();
                  } catch (Exception e) {
                    toast("请填写有效份数");
                  }
                })
            .show();
  }

  void entry() {
    if (draft == null) draft = new Draft();
    start("entry");
    heading("entry");
    LinearLayout h = row(page);
    txt(h, "快速记账", 21, ink, 0);
    TextView ai = txt(h, "✦ 截图识别", 15, purple, -2);
    click(
        ai,
        () -> {
          sync();
          guide();
        });
    LinearLayout p = panel(), r = null;
    int i = 0;
    for (String k : keys(cats())) {
      if (i % 4 == 0) r = row(p);
      String icon = new String[] {"🏠", "💧", "🧻", "🍜", "📞", "🛋", "🚌", "✧"}[i++ % 8];
      TextView v =
          btn(
              r,
              icon + "\n" + k,
              k.equals(draft.parent),
              () -> {
                sync();
                draft.parent = k;
                draft.child = cats().optJSONArray(k).optString(0);
                entry();
              });
      v.setMinHeight(dp(52));
      v.setTextSize(13);
    }
    JSONArray tags = cats().optJSONArray(draft.parent);
    LinearLayout t = row(p);
    for (int j = 0; j < tags.length(); j++) {
      String k = tags.optString(j);
      btn(
          t,
          k,
          draft.child.equals(k),
          () -> {
            sync();
            draft.child = k;
            entry();
          });
    }
    LinearLayout fields = row(page);
    title = edit(fields, "说明（默认分类）", draft.title);
    memo = edit(fields, "备注", draft.memo);
    LinearLayout pay = row(page);
    btn(
        pay,
        name(draft.payer) + " 付款 ▾",
        false,
        () -> {
          sync();
          ArrayList<String> ids = new ArrayList<>(draft.weights.keySet()),
              names = new ArrayList<>();
          for (String id : ids) names.add(name(id));
          pick(
              "选择付款人",
              names,
              i2 -> {
                draft.payer = ids.get(i2);
                entry();
              });
        });
    btn(
        pay,
        draft.weights.values().stream().allMatch(v -> v == 1) ? "均分 ▾" : "按比例 ▾",
        false,
        () -> {
          sync();
          ratio();
        });
    btn(
            pay,
            draft.day.toString(),
            false,
            () -> {
              sync();
              date(
                  draft.day,
                  d -> {
                    if (draft != null) {
                      draft.day = d;
                      entry();
                    }
                  });
            })
        .setTextSize(12);
    LinearLayout pad = panel();
    TextView value =
        txt(pad, "¥ " + (draft.amount.isEmpty() ? "0.00" : draft.amount), 26, purple, -1);
    value.setGravity(Gravity.END);
    for (String line : new String[] {"789÷", "456×", "123−", ".0⌫+"}) {
      LinearLayout keys = row(pad);
      for (String k : line.split("")) {
        if (k.isEmpty()) continue;
        TextView key =
            btn(
                keys,
                k,
                false,
                () -> {
                  String a = draft.amount;
                  draft.amount =
                      k.equals("⌫")
                          ? a.substring(0, Math.max(0, a.length() - 1))
                          : a.length() < 56 ? a + k : a;
                  value.setText("¥ " + draft.amount);
                });
        key.setTextSize(18);
      }
    }
    LinearLayout actions = row(root);
    actions.setPadding(dp(8), dp(6), dp(8), dp(9));
    actions.setBackgroundColor(white);
    btn(actions, "取消", false, this::refresh);
    btn(actions, "再记", false, () -> save(true));
    btn(actions, "完成", true, () -> save(false));
  }

  void save(boolean again) {
    sync();
    long total;
    try {
      total = cents(draft.amount);
    } catch (Exception e) {
      toast("请检查算式，金额须精确到分且不超过一百万元");
      return;
    }
    Map<String, Integer> w = new HashMap<>(draft.weights);
    w.values().removeAll(Collections.singleton(0));
    JSONObject b =
        obj(
            "g",
            gid(),
            "key",
            draft.key,
            "amount",
            total,
            "day",
            draft.day.toString(),
            "title",
            draft.title.trim().isEmpty() ? draft.child : draft.title.trim(),
            "memo",
            draft.memo,
            "kind",
            draft.parent + "/" + draft.child,
            "payer",
            draft.payer,
            "weights",
            new JSONObject(w),
            "digest",
            draft.digest);
    confirm(
        "确认入账 ¥" + money(total),
        group.optString("name")
            + " · "
            + draft.day
            + "\n"
            + b.optString("title")
            + " · "
            + draft.parent
            + "/"
            + draft.child
            + "\n"
            + name(draft.payer)
            + " 付款\n分摊份数 "
            + draft.split(),
        () -> submit(b, again));
  }

  void submit(JSONObject b, boolean again) {
    run(
        () -> api.request("post", b),
        x -> {
          if (x.optBoolean("alreadyPosted")) {
            toast("此截图已有记录，请核对流水");
            return;
          }
          toast(x.optBoolean("duplicate") ? "该请求已处理" : "已入账");
          draft = null;
          if (again) entry();
          else open(group, "流水");
        },
        () -> {
          if (screen.equals("entry")) {
            verify();
            toast("请核对流水与字段，重试沿用原请求号");
          }
        });
  }

  byte[] image;
  long expiry;

  void clearImage() {
    if (image != null) Arrays.fill(image, (byte) 0);
    image = null;
  }

  void guide() {
    start("guide");
    heading("guide");
    txt(page, "截图记账", 26, ink, -1);
    LinearLayout p = panel();
    txt(p, "01   截取支付成功页", 18, ink, -1);
    hint(p, "先遮挡姓名、单号等敏感信息");
    txt(p, "02   系统分享给「合租账本」", 18, ink, -1);
    hint(p, "或从相册选择一张 PNG、JPEG、WebP，最大 2 MiB");
    txt(p, "03   核对后再入账", 18, ink, -1);
    hint(p, "确认识别后图片将经账本服务器发送给配置的识别服务。不会自动记账。");
    if (image != null) {
      hint(p, "已选择一张图片，2 分钟内有效");
      if (book.optBoolean("vision"))
        btn(
            page,
            "同意发送并识别",
            true,
            () ->
                confirm("发送给识别服务？", "账本 · " + group.optString("name") + "\n识别结果可修改。", this::scan));
      else hint(p, "此服务未开启识别，可手动填写");
    }
    btn(
        page,
        "从相册选择",
        false,
        () -> {
          Intent pick =
              new Intent(
                      Build.VERSION.SDK_INT >= 33
                          ? "android.provider.action.PICK_IMAGES"
                          : Intent.ACTION_OPEN_DOCUMENT)
                  .setType("image/*");
          try {
            startActivityForResult(pick, 4);
          } catch (Exception e) {
            toast("无法打开相册");
          }
        });
    btn(
        page,
        "丢弃图片，手动填写",
        false,
        () -> {
          clearImage();
          entry();
        });
    btn(page, "取消", false, this::refresh);
  }

  void scan() {
    if (image == null || SystemClock.elapsedRealtime() >= expiry) {
      clearImage();
      guide();
      toast("图片已过期");
      return;
    }
    String g = gid(), pid = me();
    toast("识别中，请稍候…");
    byte[] input = image;
    image = null;
    long until = expiry;
    run(
        () -> {
          try {
            api.request("prepareScan", obj("g", g, "pid", pid));
            if (SystemClock.elapsedRealtime() >= until) throw new IOException();
            return api.request(
                "scan",
                obj("g", g, "pid", pid, "data", android.util.Base64.encodeToString(input, 2)));
          } finally {
            Arrays.fill(input, (byte) 0);
          }
        },
        x -> {
          draft = new Draft();
          draft.amount = money(x.optLong("amount")).replace(",", "");
          draft.title = x.optString("title");
          draft.day = LocalDate.parse(x.optString("day"));
          draft.digest = x.optString("digest");
          entry();
          toast(x.optBoolean("repeat") ? "重复截图，请先核对流水" : "请核对金额、分类与分摊");
        },
        () -> {
          toast("识别失败，可手动填写");
          entry();
          verify();
        });
  }

  void receive(Uri u, String type) {
    if (!api.signed() || home == null || busy) {
      toast("请登录或同步完成后重新分享");
      return;
    }
    clearImage();
    run(
        () -> {
          if (u == null
              || !"content".equals(u.getScheme())
              || checkUriPermission(u, android.os.Process.myPid(), android.os.Process.myUid(), 1)
                  != 0) throw new IOException();
          String mime = getContentResolver().getType(u);
          byte[] data;
          try (InputStream in = getContentResolver().openInputStream(u)) {
            data = Policy.read(in);
          }
          if (!Policy.format(data).equals(mime) || type != null && !type.equals(mime))
            throw new IOException();
          Bitmap decoded =
              ImageDecoder.decodeBitmap(
                  ImageDecoder.createSource(ByteBuffer.wrap(data)),
                  (dec, info, source) -> {
                    int w = info.getSize().getWidth(), h = info.getSize().getHeight();
                    if (info.isAnimated()
                        || !mime.equals(info.getMimeType())
                        || (long) w * h > 12000000
                        || Math.max(w, h) > 10000) throw new IllegalArgumentException();
                    dec.setTargetSampleSize(Math.max(1, Math.max(w, h) / 600));
                  });
          decoded.recycle();
          image = data;
          expiry = SystemClock.elapsedRealtime() + 120000;
          return obj();
        },
        x -> {
          timer.postDelayed(
              () -> {
                if (image != null && SystemClock.elapsedRealtime() >= expiry) {
                  clearImage();
                  if (screen.equals("guide") && !busy) guide();
                }
              },
              120100);
          open(preferred(), "guide");
        },
        () -> {
          clearImage();
          toast("图片无效或授权已撤销");
        });
  }

  protected void onActivityResult(int request, int status, Intent data) {
    super.onActivityResult(request, status, data);
    if (request == 4 && status == RESULT_OK && data != null && data.getClipData() == null)
      receive(data.getData(), null);
  }

  void launch(Intent intent) {
    setIntent(new Intent());
    if (api.signed() && api.prefs.getBoolean("logoutPending", false)) {
      logout();
      return;
    }
    if (!api.signed()) {
      login(false);
      if (Intent.ACTION_SEND.equals(intent.getAction())) toast("请登录后重新分享");
      return;
    }
    if (!Intent.ACTION_SEND.equals(intent.getAction())) {
      refresh();
      return;
    }
    try {
      if ((intent.getFlags() & 1) == 0
          || intent.getClipData() != null && intent.getClipData().getItemCount() != 1
          || intent.getType() == null) throw new Exception();
      Uri u = (Uri) intent.getParcelableExtra(Intent.EXTRA_STREAM);
      String mime = intent.getType();
      wipe();
      start("loading");
      hint(page, "正在检查账本权限…");
      call(
          "mobileHome",
          obj(),
          x -> {
            if (x.optBoolean("change")) {
              login(true);
              return;
            }
            home = x;
            recent = prefix(x);
            list();
            receive(u, mime);
          });
    } catch (Exception e) {
      toast("请分享单张图片并授权");
      refresh();
    }
  }

  protected void onNewIntent(Intent i) {
    super.onNewIntent(i);
    if (!busy) launch(i);
    else toast("同步中，请稍后再分享");
  }

  void verify() {
    if (home == null || busy) return;
    String id = group == null ? null : gid();
    run(
        () -> api.request("mobileHome", obj()),
        x -> {
          root.setVisibility(View.VISIBLE);
          if (!home.optString("user").equals(x.optString("user"))
              || !home.optJSONArray("groups")
                  .toString()
                  .equals(x.optJSONArray("groups").toString())) {
            boolean allowed = id == null;
            for (JSONObject z : items(x.optJSONArray("groups")))
              if (z.optString("g").equals(id)) allowed = true;
            if (!allowed
                || !membershipSame(x)
                || !home.optString("user").equals(x.optString("user"))) {
              refresh();
              return;
            }
            home = x;
            if (group != null && screen.equals(tab) && book != null) {
              call(
                  "mobileBook",
                  obj("g", id),
                  updated -> {
                    book = updated;
                    detail();
                  });
            } else if (screen.equals("home")) list();
            else if (screen.equals("mine")) mine();
          }
        },
        this::refresh);
  }

  boolean membershipSame(JSONObject updated) {
    if (group == null) return true;
    for (JSONObject z : items(updated.optJSONArray("groups")))
      if (z.optString("g").equals(gid()))
        return z.optString("pid").equals(group.optString("pid"))
            && z.optString("roster").equals(group.optString("roster"));
    return false;
  }

  Runnable poll =
      new Runnable() {
        public void run() {
          if (active) {
            verify();
            timer.postDelayed(this, 30000);
          }
        }
      };

  protected void onResume() {
    super.onResume();
    active = true;
    if (image != null && SystemClock.elapsedRealtime() >= expiry) {
      clearImage();
      if (screen.equals("guide") && !busy) guide();
    }
    if (home != null && !busy) root.setVisibility(View.INVISIBLE);
    verify();
    timer.postDelayed(poll, 30000);
  }

  protected void onPause() {
    active = false;
    timer.removeCallbacks(poll);
    super.onPause();
  }

  protected void onDestroy() {
    timer.removeCallbacksAndMessages(null);
    clearImage();
    worker.shutdown();
    super.onDestroy();
  }

  public void onBackPressed() {
    if (busy) return;
    if (home != null && !screen.equals("home")) refresh();
    else finish();
  }

  protected void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    api = new Api(this);
    root = new LinearLayout(this);
    root.setOrientation(1);
    root.setBackground(
        new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[] {0xffe6ddff, 0xfff7f6fd, 0xfff5f4fb}));
    root.setFitsSystemWindows(true);
    setContentView(root);
    launch(state == null ? getIntent() : new Intent());
  }
}
