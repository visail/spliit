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
    words = price = null;
    title = memo = username = password = null;
    sign = null;
    clearImage();
    book = group = home = null;
    Csv.clear(this);
    by = null;
    exact = "";
    limit = 40;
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
    Alerts.off(this, api);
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
    Alerts.off(this, api);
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
    refresh(false);
  }

  void refresh(boolean notices) {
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
          if (Alerts.enabled(api)) Alerts.schedule(this);
          Alerts.update(this, api, x);
          if (notices) inbox();
          else list();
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

  public void onRequestPermissionsResult(int request, String[] names, int[] grants) {
    super.onRequestPermissionsResult(request, names, grants);
    if (request == 715 && home != null && screen.equals("mine")) {
      if (grants.length > 0 && grants[0] == 0) Alerts.enable(this, api);
      else toast("未授权系统通知，仍可在账本内查看");
      mine();
      verify();
    }
  }

  void mine() {
    start("mine");
    txt(page, "我的", 27, ink, -1);
    LinearLayout p = panel();
    txt(p, home.optString("user"), 21, ink, -1);
    hint(p, "已分配 " + groups().size() + " 本  ·  登录最长 30 天");
    hint(p, "结算提醒仅显示通用提示。后台约每 30 分钟检查，系统省电可能延迟。");
    btn(
        p,
        Alerts.enabled(api) ? "关闭系统结算提醒" : "开启系统结算提醒",
        false,
        () -> {
          if (Alerts.enabled(api)) Alerts.off(this, api);
          else if (Build.VERSION.SDK_INT >= 33
              && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0) {
            requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, 715);
            return;
          } else {
            Alerts.enable(this, api);
            if (!Alerts.enabled(api)) toast("请先在系统设置允许通知");
          }
          mine();
          verify();
        });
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
    int unread = 0;
    for (JSONObject z : groups()) unread += z.optInt("unread");
    btn(page, unread == 0 ? "结算通知" : "结算通知 · " + unread + " 未读", unread > 0, this::inbox);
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
      int due = z.optInt("pending");
      btn(p, due > 0 ? "固定账单 · " + due + " 笔待确认" : "固定账单", due > 0, () -> open(z, "monthly"));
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
    open(g, target, null);
  }

  void open(JSONObject g, String target, String manual) {
    if (g == null) {
      clearImage();
      toast("暂无可用账本");
      return;
    }
    if (group != null
        && !gid().equals(g.optString("g"))
        && draft != null
        && !target.equals("guide")) clearImage();
    reports = false;
    focus = null;
    group = g;
    draft = null;
    from = today().withDayOfMonth(1);
    to = today();
    Csv.clear(this);
    by = null;
    exact = "";
    limit = 40;
    query = "";
    filter = "全部";
    call(
        "mobileBook",
        obj("g", gid()),
        x -> {
          book = x;
          api.prefs.edit().putLong(recent + gid(), System.currentTimeMillis()).apply();
          if (target.equals("monthly")) {
            monthly();
            return;
          }
          if (target.equals("entry")) {
            entry();
            return;
          }
          if (target.equals("guide")) {
            if (manual != null) {
              draft = new Draft();
              draft.setCategory(manual, true);
            }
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
              focus = null;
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
                      focus = null;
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
            limit = 40;
            to = today();
            from = to.withDayOfMonth(1);
            detail();
          });
      btn(
          dates,
          "上月",
          false,
          () -> {
            limit = 40;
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
                            if (a.isBefore(LocalDate.of(2000, 1, 1)) || b.isAfter(today())) {
                              toast("请选择 2000 年起至今天的日期");
                              return;
                            }
                            if (b.isBefore(a)) {
                              toast("结束日不能早于开始日");
                              return;
                            }
                            limit = 40;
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

  String exact = "", by = null;
  EditText words, price;

  boolean readSearch() {
    String raw = price.getText().toString().trim();
    if (!raw.isEmpty() && !raw.matches("-?[0-9]{1,8}([.][0-9]{1,2})?")) {
      toast("金额请输入元，最多两位小数");
      return false;
    }
    String text = words.getText().toString().trim();
    if (text.length() > 160) {
      toast("搜索内容过长");
      return false;
    }
    exact = raw;
    query = text;
    limit = 40;
    return true;
  }

  JSONObject criteria() {
    Long cents =
        exact.isEmpty() ? null : new java.math.BigDecimal(exact).movePointRight(2).longValueExact();
    return obj(
        "g",
        gid(),
        "from",
        from.toString(),
        "to",
        to.toString(),
        "text",
        query,
        "amount",
        cents,
        "category",
        filter,
        "payer",
        by);
  }

  void flows() {
    if (tab.equals("流水") && !group.has("pending")) {
      hint(page, "当前服务端仅支持按日期查看，升级后可搜索并导出。");
      renderRows(book.optJSONArray("rows"), false);
      return;
    }
    if (tab.equals("统计")) {
      renderRows(book.optJSONArray("rows"), true);
      return;
    }
    LinearLayout h = row(page);
    words = edit(h, "说明、备注或付款人", query);
    ((LinearLayout.LayoutParams) words.getLayoutParams()).weight = 2;
    btn(
        h,
        "搜索",
        true,
        () -> {
          if (readSearch()) detail();
        });
    LinearLayout f = row(page);
    price = edit(f, "精确金额（元）", exact);
    price.setInputType(
        InputType.TYPE_CLASS_NUMBER
            | InputType.TYPE_NUMBER_FLAG_DECIMAL
            | InputType.TYPE_NUMBER_FLAG_SIGNED);
    btn(
        f,
        filter,
        false,
        () -> {
          if (!readSearch()) return;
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
    ((LinearLayout.LayoutParams) price.getLayoutParams()).weight = 2;
    btn(
        f,
        "清空",
        false,
        () -> {
          by = null;
          query = exact = "";
          filter = "全部";
          limit = 40;
          detail();
        });
    btn(
        page,
        by == null ? "全部付款人" : "付款人 · " + name(by),
        false,
        () -> {
          if (!readSearch()) return;
          ArrayList<String> ids = new ArrayList<>(), labels = new ArrayList<>();
          ids.add(null);
          labels.add("全部付款人");
          for (JSONObject p : items(book.optJSONArray("people"))) {
            ids.add(p.optString("pid"));
            labels.add(p.optString("login") + (p.optBoolean("active") ? "" : "（已退出）"));
          }
          pick(
              "按付款人筛选",
              labels,
              i -> {
                by = ids.get(i);
                detail();
              });
        });
    call("searchRows", criteria(), r -> renderRows(r.optJSONArray("rows"), false));
  }

  void exportCsv() {
    if (!query.equals(words.getText().toString().trim())
        || !exact.equals(price.getText().toString().trim())) {
      toast("请先搜索，再分享筛选结果");
      return;
    }
    confirm(
        "分享对账 CSV？",
        from + " 至 " + to + " · 当前筛选的全部匹配流水，含成员名与备注。接收方可保存副本，请核对分享对象。",
        () ->
            call(
                "exportRows",
                criteria(),
                r -> {
                  if (!active || r.optInt("count") == 0) {
                    toast("无可分享流水");
                    return;
                  }
                  Intent i = Csv.share(this, r.optString("csv"));
                  if (Flavor.inspect(this, i)) return;
                  try {
                    startActivity(Intent.createChooser(i, "分享对账 CSV"));
                  } catch (ActivityNotFoundException e) {
                    Csv.clear(this);
                    toast("未找到分享应用");
                  }
                }));
  }

  void renderRows(JSONArray input, boolean stats) {
    Stats s = new Stats(from, to);
    if (!stats && group.has("pending") && input.length() > 0) {
      LinearLayout summary = row(page);
      txt(summary, "共 " + input.length() + " 笔", 14, muted, 0);
      btn(summary, "分享对账 CSV", false, this::exportCsv);
    }
    int n = 0;
    ArrayList<JSONObject> rows = items(input);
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
                + "   入账月 "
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

  boolean reports;
  String focus;

  void inbox() {
    call(
        "notices",
        obj(),
        x -> {
          start("inbox");
          txt(page, "结算通知", 26, ink, -1);
          hint(page, "打开查看并标为已读 · 已读不会确认账目");
          JSONArray all = x.optJSONArray("notices");
          if (all.length() == 0) hint(panel(), "暂无结算通知");
          for (JSONObject n : items(all)) {
            LinearLayout p = panel();
            boolean unread = n.isNull("read_at");
            txt(p, n.optString("name"), 19, ink, -1);
            hint(p, n.optString("issued") + " · 发起结算 · " + n.optString("period").substring(1, 9));
            btn(p, unread ? "未读 · 查看结算" : "已读 · 查看结算", unread, () -> readNotice(n));
          }
          btn(page, "返回账本", false, this::refresh);
          nav();
        });
  }

  void readNotice(JSONObject n) {
    for (JSONObject g : groups())
      if (g.optString("g").equals(n.optString("g"))) {
        call(
            "readNotice",
            obj("g", n.optString("g"), "id", n.optString("id")),
            r -> {
              group = g;
              book = r;
              draft = null;
              reports = false;
              focus = r.optString("focus");
              tab = "结算";
              from = today().withDayOfMonth(1);
              to = today();
              filter = "全部";
              query = exact = "";
              by = null;
              limit = 40;
              detail();
            });
        return;
      }
    refresh();
  }

  void reloadBill(String period) {
    call(
        "mobileBook",
        obj("g", gid()),
        x -> {
          book = x;
          focus = period;
          detail();
        });
  }

  String settlementTime(JSONObject record, String field) {
    try {
      return Instant.parse(record.optString(field))
              .atZone(ZoneId.of("Asia/Shanghai"))
              .format(
                  java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm", Locale.CHINA))
          + " 北京时间";
    } catch (DateTimeException e) {
      return str(record, field);
    }
  }

  void bills() {
    if (focus != null) {
      btn(
          page,
          "‹ 全部结算",
          false,
          () -> {
            focus = null;
            reports = false;
            detail();
          });
    } else {
      LinearLayout switches = row(page);
      btn(
          switches,
          "实际结算",
          !reports,
          () -> {
            reports = false;
            detail();
          });
      btn(
          switches,
          "月度对账",
          reports,
          () -> {
            reports = true;
            detail();
          });
      if (reports) hint(page, "每月自动出账，仅供核对。无需付款或确认。");
      else {
        LinearLayout actions = row(page);
        btn(actions, "预览立即结算", true, this::preview);
        btn(actions, "刷新结算状态", false, () -> reloadBill(null));
        hint(page, "支持跨月合并 · 只纳入尚未发起结算的流水");
      }
    }
    ArrayList<JSONObject> ordered = items(book.optJSONArray("bills"));
    ordered.sort(Comparator.comparingInt(b -> "结算中".equals(b.optString("state")) ? 0 : 1));
    int shown = 0;
    for (JSONObject b : ordered) {
      String period = b.optString("period"), mode = b.optString("mode");
      boolean report = mode.equals("report"), batch = mode.equals("batch");
      if (focus != null ? !period.equals(focus) : reports != report) continue;
      shown++;
      JSONObject frozen = b.optJSONObject("snapshot"), balances = frozen.optJSONObject("balances");
      ArrayList<JSONObject> lines = items(frozen.optJSONArray("rows"));
      boolean settled = "已结清".equals(b.optString("state"));
      LinearLayout p = panel(), head = row(p);
      txt(
          head,
          batch ? "结算 · " + period.substring(1, 9) : period + (report ? " 月报" : " 旧制月结"),
          17,
          ink,
          0);
      TextView badge =
          txt(head, "  " + (report ? "只对账" : b.optString("state")) + "  ", 14, purple, -2);
      badge.setBackground(bg(snow, 12));
      List<String> dates = new ArrayList<>();
      for (JSONObject tx : lines) dates.add(tx.optString("day"));
      hint(
          p,
          (dates.isEmpty() ? "" : Collections.min(dates) + " 至 " + Collections.max(dates) + "  ·  ")
              + lines.size()
              + " 笔");
      if (batch) hint(p, name(frozen.optString("actor")) + " 发起");
      if (report) hint(p, b.optString("state"));
      JSONObject mineBalance = balances.optJSONObject(me());
      if (mineBalance != null) {
        long net = mineBalance.optLong("total");
        String title =
            report ? "本人月度净额" : settled ? "本人结清净额" : net > 0 ? "本批净应收" : net < 0 ? "本批净应付" : "本批净额";
        txt(p, title + "  ¥ " + money(report || settled ? net : Math.abs(net)), 22, purple, -1);
        hint(
            p,
            "本人实付 ¥"
                + money(mineBalance.optLong("paid"))
                + "   ·   应摊 ¥"
                + money(mineBalance.optLong("paidFor")));
      } else hint(p, "你未参与本批账目");
      JSONArray waiting = b.optJSONArray("waiting");
      boolean mine = false;
      StringJoiner names = new StringJoiner("、");
      if (batch) {
        for (int i = 0; i < waiting.length(); i++) {
          String pid = waiting.optString(i);
          names.add(name(pid));
          mine |= pid.equals(me());
        }
        int total = balances.length(), done = total - waiting.length();
        txt(p, "成员确认进度    " + done + " / " + total, 14, ink, -1);
        ProgressBar bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(Math.max(1, total));
        bar.setProgress(done);
        bar.setProgressTintList(android.content.res.ColorStateList.valueOf(purple));
        bar.setContentDescription("已确认 " + done + " 人，共 " + total + " 人");
        add(p, bar, -1, 8, 3);
        if (mine)
          btn(
              p,
              "确认本人账目",
              false,
              () ->
                  confirm(
                      "核对无误？",
                      "只确认本人账目，转账和到账仍需分别记录。",
                      () ->
                          call("ack", obj("g", gid(), "period", period), r -> reloadBill(period))));
        if (waiting.length() > 0) hint(p, "待确认 · " + names);
      }
      boolean action = false;
      int transfers = 0;
      for (JSONObject t : items(book.optJSONArray("payments"))) {
        if (!period.equals(t.optString("period"))) continue;
        transfers++;
        String a = t.optString("debtor"),
            z = t.optString("creditor"),
            line = name(a) + " → " + name(z) + "    ¥ " + money(t.optLong("cents"));
        boolean sent = !t.isNull("sent"), received = !t.isNull("received");
        LinearLayout pay = box(p, false, -1, 9);
        pay.setBackground(bg(snow, 12));
        pay.setPadding(dp(12), dp(7), dp(12), dp(9));
        txt(pay, line, 16, ink, -1)
            .setContentDescription(
                name(a) + " 向 " + name(z) + " 支付 " + money(t.optLong("cents")) + " 元");
        hint(
            pay,
            received
                ? "已到账 · " + settlementTime(t, "received")
                : sent ? "已转，待收款人核实 · " + settlementTime(t, "sent") : "待付款人自行转账");
        if (!received && me().equals(sent ? z : a)) {
          action = true;
          String label = sent ? "确认到账" : "标记已转";
          btn(
              pay,
              label,
              true,
              () ->
                  confirm(
                      label,
                      line + "\n请先核实实际转账。这里只记录状态。",
                      () ->
                          call(
                              sent ? "received" : "sent",
                              obj("g", gid(), "id", t.optString("id")),
                              r -> reloadBill(period))));
        }
      }
      if (!report) {
        if (transfers == 0) hint(p, "无需转账");
        if (settled) hint(p, "已结清 · 仅供查阅");
        else if (!action && !mine) hint(p, "暂无本人操作，等待其他成员处理");
      }
      btn(
          p,
          "查看分摊与流水",
          false,
          () -> {
            StringBuilder text = new StringBuilder();
            for (String id : keys(balances)) {
              JSONObject v = balances.optJSONObject(id);
              text.append(
                  name(id)
                      + " · 实付 "
                      + money(v.optLong("paid"))
                      + "  应摊 "
                      + money(v.optLong("paidFor"))
                      + "  净额 "
                      + money(v.optLong("total"))
                      + "\n");
            }
            for (JSONObject tx : lines)
              text.append(
                  "\n"
                      + tx.optString("day")
                      + "  "
                      + tx.optString("title")
                      + "  "
                      + name(tx.optString("payer"))
                      + "  ¥"
                      + money(tx.optLong("amount")));
            dialog =
                new AlertDialog.Builder(this)
                    .setTitle("账目明细")
                    .setMessage(text.toString())
                    .setPositiveButton("关闭", null)
                    .show();
          });
    }
    if (shown == 0) hint(panel(), reports ? "暂无月报" : "暂无结算批次，可先预览待结流水");
  }

  void monthly() {
    call(
        "monthly",
        obj("g", gid()),
        data -> {
          start("monthly");
          heading("monthly");
          txt(page, "固定账单", 25, ink, -1);
          hint(page, "到期只生成草稿。核对后才会计入流水与结算。");
          btn(page, "＋ 新建每月模板", true, () -> editMonthly(null, true));
          JSONArray due = data.optJSONArray("drafts");
          txt(page, "待确认  ·  " + due.length(), 18, ink, -1);
          if (due.length() == 0) hint(panel(), "暂无到期草稿");
          for (JSONObject item : items(due)) monthlyCard(item, false);
          txt(page, "每月模板", 18, ink, -1);
          for (JSONObject item : items(data.optJSONArray("templates"))) monthlyCard(item, true);
          hint(page, "短月取最后一天。修改或暂停仅影响未来，已有草稿保留。");
          btn(page, "返回流水", false, () -> open(group, "流水"));
        });
  }

  String departed(JSONObject item) {
    StringJoiner j = new StringJoiner("、");
    JSONArray a = item.optJSONArray("removed");
    for (int i = 0; i < a.length(); i++) j.add(name(a.optString(i)));
    return j.toString();
  }

  void monthlyCard(JSONObject item, boolean template) {
    JSONObject c = item.optJSONObject("config");
    LinearLayout p = panel(), h = row(p);
    txt(h, c.optString("title"), 18, ink, 0);
    txt(h, c.isNull("amount") ? "金额待填" : "¥ " + money(c.optLong("amount")), 17, purple, -2);
    boolean on = item.optBoolean("enabled");
    hint(
        p,
        (template
                ? ("每月 " + c.optInt("dueDay") + " 日 · " + (on ? "已启用" : "已暂停"))
                : item.optString("due") + " 到期")
            + " · "
            + c.optString("kind"));
    JSONObject w = c.optJSONObject("weights");
    StringJoiner split = new StringJoiner(" / ");
    for (String pid : keys(w)) split.add(name(pid) + " " + w.optInt(pid) + " 份");
    hint(p, name(c.optString("payer")) + " 付款 · " + split);
    String gone = departed(item);
    if (!gone.isEmpty()) txt(p, "成员已退出：" + gone + "，请重新核对付款和分摊", 14, 0xffa43a23, -1);
    LinearLayout actions = row(p);
    btn(actions, template ? "编辑模板" : "核对草稿", !template, () -> editMonthly(item, template));
    if (template)
      btn(
          actions,
          on ? "暂停" : "启用",
          false,
          () -> {
            if (!on && !gone.isEmpty()) {
              toast("请先编辑模板，修正已退出成员");
              return;
            }
            confirm(
                on ? "暂停模板？" : "重新启用？",
                "已有草稿保留，停用期间不追补。",
                () ->
                    call(
                        "toggleMonthly",
                        obj(
                            "g",
                            gid(),
                            "enabled",
                            !on,
                            "id",
                            item.optString("id"),
                            "revision",
                            item.optInt("revision")),
                        r -> monthly()));
          });
  }

  void editMonthly(JSONObject item, boolean template) {
    Draft d = new Draft();
    d.template = template;
    if (item != null) {
      JSONObject c = item.optJSONObject("config"), w = c.optJSONObject("weights");
      d.source = item.optString("id");
      d.version = item.optInt("revision");
      d.title = c.optString("title");
      d.dueDay = c.optInt("dueDay");
      d.payer = c.optString("payer");
      d.reviewed = item.optJSONArray("removed");
      d.weights.replaceAll((k, v) -> w.optInt(k, 0));
      String[] cat = c.optString("kind").split("/");
      d.parent = cat[0];
      d.child = cat[1];
      if (!c.isNull("amount")) d.amount = money(c.optLong("amount")).replace(",", "");
      if (!template) d.day = LocalDate.parse(item.optString("due"));
      if (d.reviewed.length() > 0) {
        d.needsSplit = true;
        confirm(
            "原成员已退出",
            departed(item) + " 已退出。继续后须重新设置分摊份数，已退出的付款人也须重新选择。",
            () -> {
              draft = d;
              entry();
            });
        return;
      }
    } else {
      d.source = d.key;
      d.parent = "房租";
      d.child = "月租";
      d.dueDay = today().getDayOfMonth();
    }
    draft = d;
    entry();
  }

  void saveMonthly() {
    sync();
    if (draft.title.trim().isEmpty()) {
      toast("请填写账单名称");
      return;
    }
    if (!draft.weights.containsKey(draft.payer) || draft.needsSplit) {
      toast("请重新选择有效付款人并核对分摊份数");
      return;
    }
    Long amount = null;
    if (!draft.amount.isEmpty() || !draft.template) {
      try {
        amount = cents(draft.amount);
      } catch (Exception e) {
        toast("请输入正金额，精确到分");
        return;
      }
    }
    Map<String, Integer> w = new LinkedHashMap<>(draft.weights);
    w.values().removeAll(Collections.singleton(0));
    if (w.isEmpty()) {
      toast("请至少选择一名参与人");
      return;
    }
    boolean template = draft.template;
    JSONObject b =
        obj(
            "g",
            gid(),
            "id",
            draft.source,
            "revision",
            draft.version,
            "title",
            draft.title.trim(),
            "amount",
            amount,
            "kind",
            draft.parent + "/" + draft.child,
            "dueDay",
            draft.dueDay,
            "day",
            draft.day.toString(),
            "payer",
            draft.payer,
            "weights",
            new JSONObject(w),
            "reviewed",
            draft.reviewed,
            "memo",
            draft.memo);
    confirm(
        template ? "保存每月模板？" : "确认草稿入账？",
        group.optString("name")
            + " · "
            + draft.title
            + "\n"
            + (template ? "每月 " + draft.dueDay + " 日" : draft.day.toString())
            + " · "
            + (amount == null ? "每次填写金额" : "¥ " + money(amount))
            + "\n"
            + b.optString("kind")
            + " · "
            + name(draft.payer)
            + " 付款\n分摊份数 "
            + draft.split()
            + (template ? "\n到期只生成草稿，已有草稿不修改。" : "\n确认后才会记入本账本。"),
        () ->
            run(
                () -> api.request(template ? "saveMonthly" : "confirmMonthly", b),
                x -> {
                  toast(x.optBoolean("duplicate") ? "该请求已处理，请核对记录" : template ? "模板已保存" : "已入账");
                  draft = null;
                  open(group, template ? "monthly" : "流水");
                },
                () -> {
                  toast("未能保存，请核对名称、成员及最新状态");
                  verify();
                }));
  }

  class Draft {
    boolean template, needsSplit, manualCategory, suggested;

    boolean setCategory(String value, boolean manual) {
      if (value == null) return false;
      String[] parts = value.split("/", -1);
      if (parts.length != 2) return false;
      JSONArray tags = cats().optJSONArray(parts[0]);
      if (tags == null) return false;
      for (int i = 0; i < tags.length(); i++) {
        if (!parts[1].equals(tags.optString(i))) continue;
        parent = parts[0];
        child = parts[1];
        manualCategory = manual;
        suggested = !manual;
        return true;
      }
      return false;
    }

    void scanCategory(String suggestion) {
      if (manualCategory) return;
      parent = child = "";
      suggested = false;
      setCategory(suggestion, false);
    }

    int dueDay, version;
    String source;
    JSONArray reviewed = new JSONArray();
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
      for (String id : weights.keySet())
        if (weights.get(id) > 0) j.add(name(id) + " " + weights.get(id));
      return j.toString();
    }
  }

  Draft draft;
  EditText title, memo;

  void sync() {
    draft.title = title.getText().toString();
    if (!draft.template) draft.memo = memo.getText().toString();
  }

  void presetRequest(String op, JSONObject body, Done done) {
    run(
        () -> api.request(op, body),
        r -> {
          if (draft != null && gid().equals(body.optString("g"))) done.accept(r);
        },
        () -> {
          toast("请核对成员、方案名和版本，重新加载后再试");
          verify();
        });
  }

  void presets() {
    presetRequest("presets", obj("g", gid()), this::showPresets);
  }

  String presetText(JSONObject item) {
    JSONObject weights = item.optJSONObject("weights");
    Set<String> unavailable = new HashSet<>();
    JSONArray removed = item.optJSONArray("removed");
    if (removed != null)
      for (int i = 0; i < removed.length(); i++) unavailable.add(removed.optString(i));
    StringJoiner s = new StringJoiner(" · ");
    for (String id : keys(weights))
      s.add(
          name(id)
              + " "
              + weights.optInt(id)
              + " 份"
              + (unavailable.contains(id) ? "（已退出或停用）" : ""));
    return s.toString();
  }

  void showPresets(JSONObject result) {
    start("presets");
    txt(page, "我的分摊方案", 22, ink, -1);
    hint(page, group.optString("name") + " · 仅自己可见。只套用参与人和份数，保存方案不会入账。");
    btn(page, "＋ 按本笔份数新建", true, () -> editPreset(null));
    btn(page, "返回本笔", false, this::entry);
    if (result.optJSONArray("presets").length() == 0) hint(panel(), "还没有方案，可保存房租比例或水电均分。");
    for (JSONObject item : items(result.optJSONArray("presets"))) {
      LinearLayout card = panel();
      txt(card, item.optString("name"), 18, ink, -1);
      hint(card, presetText(item));
      JSONObject body =
          obj("g", gid(), "id", item.optString("id"), "revision", item.optInt("revision"));
      boolean invalid = item.optJSONArray("removed").length() > 0;
      if (invalid) txt(card, "有成员已退出或停用，请编辑并重新核对份数", 14, 0xffa43a23, -1);
      LinearLayout a = row(card);
      if (!invalid)
        btn(
            a,
            "套用",
            true,
            () ->
                presetRequest(
                    "applyPreset",
                    body,
                    r -> {
                      JSONObject w = r.optJSONObject("weights");
                      if (!draft.weights.keySet().containsAll(keys(w))) {
                        toast("成员已变更，请重新打开账本");
                        verify();
                        return;
                      }
                      draft.weights.replaceAll((k, v) -> w.optInt(k, 0));
                      entry();
                    }));
      btn(a, "编辑", false, () -> editPreset(item));
      btn(
          a,
          "删除",
          false,
          () ->
              confirm(
                  "删除个人方案？",
                  item.optString("name") + " · 本笔和历史流水均不变",
                  () -> presetRequest("deletePreset", body, this::showPresets)));
    }
  }

  void editPreset(JSONObject item) {
    start("editPreset");
    txt(page, item == null ? "新建个人方案" : "编辑个人方案", 22, ink, -1);
    hint(page, "只保存到本账本 · 0 不参与 · 正整数最多 100 万份");
    LinearLayout p = panel();
    EditText label = edit(p, "方案名称", item == null ? "" : item.optString("name"));
    JSONObject initial =
        item == null ? new JSONObject(draft.weights) : item.optJSONObject("weights");
    JSONArray removed = item == null ? new JSONArray() : item.optJSONArray("removed");
    if (removed.length() > 0)
      txt(p, "原方案 · " + presetText(item) + "。请重新填写在组成员的份数。", 14, 0xffa43a23, -1);
    Map<String, EditText> fields = new LinkedHashMap<>();
    Set<String> excluded = new HashSet<>();
    for (int i = 0; i < removed.length(); i++) excluded.add(removed.optString(i));
    for (String id : draft.weights.keySet()) {
      if (excluded.contains(id)) continue;
      LinearLayout h = row(p);
      txt(h, name(id), 15, ink, 0);
      EditText input =
          edit(h, "份数", removed.length() > 0 ? "" : String.valueOf(initial.optInt(id, 0)));
      input.setInputType(2);
      fields.put(id, input);
    }
    String id = item == null ? UUID.randomUUID().toString() : item.optString("id");
    LinearLayout buttons = row(page);
    btn(buttons, "取消", false, this::presets);
    btn(
        buttons,
        "保存方案",
        true,
        () -> {
          String n = label.getText().toString().trim();
          if (n.isEmpty() || n.length() > 60) {
            toast("请输入 1 至 60 字的名称");
            return;
          }
          Map<String, Integer> chosen = new LinkedHashMap<>();
          try {
            for (String pid : fields.keySet()) {
              int v = Integer.parseInt(fields.get(pid).getText().toString());
              if (v < 0 || v > 1000000) throw new NumberFormatException();
              if (v > 0) chosen.put(pid, v);
            }
            if (chosen.isEmpty()) throw new NumberFormatException();
          } catch (NumberFormatException e) {
            toast("请逐人填写有效份数，至少一人参与");
            return;
          }
          JSONObject b =
              obj(
                  "g",
                  gid(),
                  "name",
                  n,
                  "weights",
                  new JSONObject(chosen),
                  "reviewed",
                  removed,
                  "id",
                  id,
                  "revision",
                  item == null ? 0 : item.optInt("revision"));
          Runnable save = () -> presetRequest("savePreset", b, this::showPresets);
          if (removed.length() > 0) confirm("确认移除失效成员？", "新的参与人 · " + presetText(b), save);
          else save.run();
        });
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
                  draft.needsSplit = false;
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
                    draft.needsSplit = false;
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
    boolean recurring = draft.source != null;
    heading(recurring ? "monthly" : "entry");
    LinearLayout h = row(page);
    txt(h, draft.template ? "每月模板" : recurring ? "核对到期草稿" : "快速记账", 21, ink, 0);
    if (recurring) {
      hint(page, draft.template ? "默认金额可留空，短月取最后一天" : "只修改这次草稿，模板保持不变");
      if (draft.needsSplit || !draft.weights.containsKey(draft.payer))
        txt(page, "原成员已退出，请重新核对付款人和分摊", 14, 0xffa43a23, -1);
    } else {
      TextView ai = txt(h, "✦ 截图识别", 15, purple, -2);
      click(
          ai,
          () -> {
            sync();
            guide();
          });
    }
    if (draft.parent.isEmpty()) txt(page, "未能确定分类，请手动选择", 14, 0xff914018, -1);
    else if (draft.suggested) hint(page, "识别建议 · " + draft.parent + " / " + draft.child + " · 可更改");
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
                draft.manualCategory = true;
                draft.suggested = false;
                draft.parent = k;
                draft.child = cats().optJSONArray(k).optString(0);
                entry();
              });
      v.setMinHeight(dp(52));
      v.setTextSize(13);
    }
    JSONArray tags = cats().optJSONArray(draft.parent);
    LinearLayout t = row(p);
    for (int j = 0; tags != null && j < tags.length(); j++) {
      String k = tags.optString(j);
      btn(
          t,
          k,
          draft.child.equals(k),
          () -> {
            sync();
            draft.manualCategory = true;
            draft.suggested = false;
            draft.child = k;
            entry();
          });
    }
    LinearLayout fields = row(page);
    title = edit(fields, recurring ? "账单名称" : "说明（默认分类）", draft.title);
    if (!draft.template) memo = edit(fields, "备注", draft.memo);
    LinearLayout pay = row(page);
    btn(
        pay,
        draft.weights.containsKey(draft.payer) ? name(draft.payer) + " 付款 ▾" : "重选付款人",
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
        draft.needsSplit
            ? "重设份数"
            : draft.weights.values().stream().allMatch(v -> v == 1) ? "均分 ▾" : "按比例 ▾",
        false,
        () -> {
          sync();
          ratio();
        });
    if (draft.template)
      btn(
          pay,
          "每月 " + draft.dueDay + " 日",
          false,
          () -> {
            sync();
            List<String> days = new ArrayList<>();
            for (int iDay = 1; iDay <= 31; iDay++) days.add(iDay + " 日");
            pick(
                "每月哪一天到期",
                days,
                index -> {
                  draft.dueDay = index + 1;
                  entry();
                });
          });
    else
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
    if (!recurring) {
      LinearLayout splits = row(page);
      btn(
          splits,
          "常用分摊",
          false,
          () -> {
            sync();
            presets();
          });
      txt(splits, "份数 · " + draft.split(), 13, muted, 0);
    }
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
    if (recurring) {
      btn(actions, "取消", false, () -> open(group, "monthly"));
      btn(
          actions,
          "清空金额",
          false,
          () -> {
            sync();
            draft.amount = "";
            entry();
          });
      btn(actions, draft.template ? "保存模板" : "确认入账", true, this::saveMonthly);
      return;
    }
    btn(actions, "取消", false, this::refresh);
    btn(actions, "再记", false, () -> save(true));
    btn(actions, "完成", true, () -> save(false));
  }

  void save(boolean again) {
    sync();
    if (draft.parent.isEmpty() || draft.child.isEmpty()) {
      toast("请先选择分类并核对二级标签");
      return;
    }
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

  String manualKind() {
    return draft != null && draft.source == null && draft.manualCategory
        ? draft.parent + "/" + draft.child
        : null;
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
          String picked = manualKind();
          draft = new Draft();
          draft.setCategory(picked, true);
          draft.scanCategory(str(x, "suggestedKind"));
          draft.amount = money(x.optLong("amount")).replace(",", "");
          draft.title = x.optString("title");
          draft.day = LocalDate.parse(x.optString("day"));
          draft.digest = x.optString("digest");
          entry();
          toast(x.optBoolean("repeat") ? "重复截图，请先核对流水" : "请核对金额、分类与分摊");
        },
        () -> {
          toast("识别失败，可手动填写");
          if (draft == null) draft = new Draft();
          draft.scanCategory(null);
          entry();
          verify();
        });
  }

  void receive(Uri u, String type) {
    receive(u, type, manualKind());
  }

  void receive(Uri u, String type, String picked) {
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
          open(preferred(), "guide", picked);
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
      refresh(Alerts.OPEN.equals(intent.getAction()));
      return;
    }
    try {
      if ((intent.getFlags() & 1) == 0
          || intent.getClipData() != null && intent.getClipData().getItemCount() != 1
          || intent.getType() == null) throw new Exception();
      Uri u = (Uri) intent.getParcelableExtra(Intent.EXTRA_STREAM);
      String mime = intent.getType();
      String picked = manualKind();
      String oldGroup = picked == null ? null : gid(), oldMember = picked == null ? null : me();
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
            JSONObject target = preferred();
            boolean same =
                target != null
                    && target.optString("g").equals(oldGroup)
                    && target.optString("pid").equals(oldMember);
            receive(u, mime, same ? picked : null);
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
          Alerts.update(this, api, x);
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
            } else if (screen.equals("monthly")) monthly();
            else if (screen.equals("inbox")) inbox();
            else if (screen.equals("home")) list();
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
    Csv.clear(this);
    timer.removeCallbacksAndMessages(null);
    clearImage();
    worker.shutdown();
    super.onDestroy();
  }

  public void onBackPressed() {
    if (busy) return;
    if (screen.equals("结算") && focus != null) {
      focus = null;
      detail();
      return;
    }
    if (screen.equals("editPreset")) {
      presets();
      return;
    }
    if (screen.equals("presets")) {
      entry();
      return;
    }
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
