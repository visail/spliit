# 合租账本 · 独立 Android 客户端

适用于已运行 visail/spliit roommate a11bdfc7 的小型合租账本。用户端固定 https://ledger.visail.top ，沿用同一账号和 NAS 数据。包名 top.visail.flat，可与旧 TWA 共存。不同应用的登录状态相互独立，首次需要输入账号密码。临时密码需在应用中改为 12–128 字符的新密码。后台继续用浏览器访问 /admin。

## NAS 升级

1. 在原 Compose 目录验证项目名、卷和备份空间。用原有 .env，勿把数据库密码、管理员凭据、域名隧道令牌或视觉密钥复制进源码。下面命令在维护窗口执行。先用旧版本备份到项目外，并确认目录仅管理员可读。

   ```sh
   umask 077
   backup="$HOME/room-before-native-$(date +%Y%m%d-%H%M%S).dump"
   docker compose exec -T db pg_dump -U room -d room -Fc > "$backup"
   docker compose exec -T db pg_restore -l < "$backup" > /dev/null
   ```

2. 留存旧代码和镜像，解压本版源码到新目录。使用原项目名、原 ledger 卷、同一 .env 和同一数据库。确认 APP_ORIGIN=https://ledger.visail.top 无尾斜杠。Compose 默认项目名 spliit-room，若旧版显式使用 -p，则所有命令沿用该值。不可运行 down -v。保持 cloudflared 仅转发账本，宿主机目标为 127.0.0.1:3000，容器内须用受限网络地址。数据库及 NAS 管理口不对公网发布。保留 Origin、Cookie、Set-Cookie、Content-Length 和 JSON 请求体，关闭业务缓存、请求体日志，允许至少 3 MiB。原生应用无法完成网页验证码、重定向和 Cloudflare Access 互动登录，请先核查 /api 策略，后台可另行限制。无需调整 TWA 的 assetlinks。
3. 在新目录使用原环境文件的绝对路径运行以下命令，前提是旧 db 健康且项目名一致。

   ```sh
   export ROOM_ENV=/absolute/path/to/original/.env
   docker compose --env-file "$ROOM_ENV" config -q
   docker compose --env-file "$ROOM_ENV" ps db
   docker compose --env-file "$ROOM_ENV" up -d --no-deps --build app
   docker compose --env-file "$ROOM_ENV" ps
   curl -fsS http://127.0.0.1:3000/health
   ```

4. 启动自动执行原 Prisma 迁移及 room/schema.sql，仅为 posting 加可空 kind、memo。保留原表和账单，未分类的旧数据不补写。验证旧网页登录和已有账单，再侧载客户端。用两个临时成员与独立测试账本验证授权、分享前取消、确认入账、撤销登录和月结。回退时重新启用旧版 app，新列保留。若必须还原备份，先停止写入并备份升级后的数据，按根 README 恢复至隔离库核对，避免覆盖新增流水。

## 使用和数据口径

- 首页默认按本机本账号最近打开排序，其次按最近录入时间。本人实付为全期含冲销金额。详情三页分别为流水、结算和统计。点账本名切换，点趋势看按日金额。流水默认当月，支持日期范围、一级分类、说明或备注筛选。统计仅按日期过滤。
- 统计按北京时间交易日闭区间。本月至今天，上月为完整上月，自定义包含首尾。账本支出含负数冲销，实付取付款人，应摊取服务端按原记录算出的份额。以整数分合计后除以区间自然日数，含零消费日，日均四舍五入到分。转账只在结算显示。补录的交易日和结算期可能不同，月结快照沿用原规则。更正仍从网页执行。
- 底部记账，选择分类和子类，点均分改份数，0 表示不参与。键盘支持优先级，正金额最终须精确到分，上限一百万元。完成或再记均需确认，成功后清空。重试保留同一 UUID。进程终止会丢弃草稿，网络结果不明时先核对流水再重录。
- 微信、支付宝或相册可分享单图，也可在截图指南选图。仅接收单次授权 content URI，PNG/JPEG/WebP，最多 2 MiB、1200 万像素且单边不超过 10000，拒绝动画。未登录时先登录再分享。原图只存进程内存，最多两分钟，休眠唤醒和发送前复核。主动同意后才由服务器转发配置的视觉服务，原图不归档。识别仅预填，分类、付款、日期、金额和份数需自行核对。重复图有提示，失败可改手填。使用前先遮挡个人资料。
- 不保存密码。Android Keystore AES-GCM 密封 aa Cookie，绑定 HTTPS origin，禁止跳转、明文流量、系统备份与截屏。不接收管理会话。普通会话最长 30 天，服务端随请求核验，401 清理，退出向服务器注销，断网注销未成功会在下次启动重试。仅保存按账号区分的最近打开标识与时间，不持久化账本内容。前台每 30 秒及恢复时检查归属，服务端撤权立即拒绝后续读取和写入，已打开页面清理存在轮询延迟。

## API 对照

唯一入口为同源 POST /api，JSON 的 op 指定操作。沿用严格 Origin、Secure、HttpOnly、SameSite=Strict 和服务端有效期。无跨域放宽、原生绕过或管理接口。

| 操作 | 适配 |
| --- | --- |
| login、change、logout | 沿用用户会话和临时密码规则 |
| mobileHome | 新增，仅有效成员的 groups，含 g、pid、name、members、roster 成员变化标识、activity、created、paid 累计分字符串及顶层 categories。临时会话仅提示 change |
| mobileBook | 新增，传 g，沿用 book 归属检查，返回 me、people、vision、bills、payments 和 rows，每行增加 myShare 整数分 |
| post | 可选 kind 为服务器字典中的一级/二级路径，memo 最长 100 字符。沿用原 UUID、权重、冲销和截图摘要去重 |
| prepareScan、scan | 沿用 g 与 pid 预检和服务端限额，确认后才发送 base64 |
| sent、received | 原有付款、收款身份校验与幂等状态更新 |

## 构建与测试

云端使用 JDK 21、Android SDK Platform 35、Build Tools 35.0.0、Bash、OpenSSL 和 zip。基于现有可用工具使用 Java 原生 View，无 Gradle、WebView、TWA 或远程代码。最低 Android 9。仓库根目录执行

```sh
export ANDROID_HOME=/absolute/path/to/sdk
bash native/build.sh
java -m jdk.compiler/com.sun.tools.javac.Main -d native/artifacts/test native/src/Maths.java native/tests/MathTest.java
java -ea -cp native/artifacts/test top.visail.flat.MathTest
java -m jdk.compiler/com.sun.tools.javac.Main -d native/artifacts/test native/src/Policy.java native/tests/PolicyTest.java
java -ea -cp native/artifacts/test top.visail.flat.PolicyTest
```

产物 native/artifacts/ledger.apk。默认临时 RSA 测试签名，每次构建都不同。仅供测试，私钥随临时目录清除。切换签名需卸载新版原生包并重新登录，先确认账本已同步。长期正式签名请本地安全保管单一密钥 PKCS12，设置 SIGN_STORE 指向密钥库，用交互式 read -rs SIGN_PASS 并 export SIGN_PASS，构建后 unset SIGN_PASS。密钥密码和库密码保持一致，升级递增 versionCode 且延用同一证书。切勿交出私钥。

隔离环境需预装项目锁定依赖、Node、PostgreSQL 17 工具、OpenSSL、certutil 与 Chromium。仅在无生产配置的独立测试机执行，PG_BIN 指向含 initdb、postgres 的 bin，CHROMIUM 指向测试浏览器。模拟器需 SDK platform-tools、emulator、Python 3、专用空白 Android 11 x86_64 AVD Room，放在 ANDROID_HOME/avd，不能连接个人设备。每次生成临时数据库和本地 CA。QA 专用包 top.visail.flat.qa 仅信任该测试 CA，使用 adb reverse 和本地随机账号，测试控制器及临时登录辅助路径不进入交付 APK 或服务端。

```sh
bash native/tests/env.sh
bash native/tests/env.sh web
bash native/tests/env.sh emulator
```

预期输出与验收边界见 [验收记录](RESULTS.md)。暂缓统计图片导出、跨账本汇总和离线记账。大账本仍整本拉取，客户端响应上限 1600 万字符。
