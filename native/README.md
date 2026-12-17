# 原生 Android 编译与更新

本应用用 Java 和 Android View 编写，最低 Android 9（API 28），目标 API 35。包名 `top.visail.flat` 是既有应用标识。服务地址在构建时由 APP_ORIGIN 生成，APK 没有默认站点和运行时切换入口。无需 Android Studio、Gradle、WebView、TWA 或 Digital Asset Links。

## 一、准备工具

以下命令适用于 Linux x86_64 和 Bash。从全新源码根目录执行。仅编译 APK 需要完整 OpenJDK 21（含 jdk.compiler、keytool）、Node.js 24、Android SDK、zip、OpenSSL、GNU coreutils 和 sed。运行构建检查还需 unzip、binutils 的 strings。无需 npm 安装或服务端密码。

1. 安装 JDK 21 和 Node.js 24。确保 PATH 中 java 和 keytool 来自同一 JDK。
2. 从 [Android 官方下载页](https://developer.android.com/studio#command-line-tools-only)下载 Linux 命令行工具，按官方校验和验证。将解压的 bin、lib 等放入 `$HOME/Android/Sdk/cmdline-tools/latest/`。已有 SDK 可直接使用其绝对路径。
3. 执行以下命令，阅读并接受适用的 SDK 许可。

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"
java -version
java --list-modules | grep jdk.compiler
node --version
sdkmanager --sdk_root="$ANDROID_HOME" --licenses
sdkmanager --sdk_root="$ANDROID_HOME" "platforms;android-35" "build-tools;35.0.0" "platform-tools"
test -f "$ANDROID_HOME/platforms/android-35/android.jar"
test -f "$ANDROID_HOME/build-tools/35.0.0/core-lambda-stubs.jar"
```

脚本默认使用 Build Tools 35.0.0。若设置 BUILD_TOOLS，它必须是包含 d8、aapt2、aapt、zipalign 和 apksigner 的绝对目录。使用 JDK 21 编译 Java 8 目标字节码时可能出现旧目标版本提示。

## 二、绑定自己的服务

先完成[服务端部署](../docs/deployment.md)，确认外部地址返回正确的 /health 和 /capabilities。以下示例中的域名必须换成自己的正式域名。

```bash
export APP_ORIGIN=https://ledger.example.com
unset SIGN_STORE SIGN_PASS
bash native/build.sh
```

构建从当前终端读取 APP_ORIGIN，**不会自动读取服务端 .env**。只需导出地址，无需将数据库、管理或模型凭据复制到编译机。地址只接受完整 HTTPS 源，可包含 1–65535 的端口。使用 ASCII 主机名，国际化域名请先转为 Punycode。默认 443、主机大小写和末尾单个斜杠会规范化。禁止用户名密码、子路径、查询、片段、明文和空值。例如 `https://rent.example.org:8443` 会保留端口。域名是公开信息，能从 APK 中读取。

脚本在临时目录生成 Flavor.java，编译、对齐、签名、验证成功后才发布到 `native/artifacts/ledger.apk`。以命令成功退出和最新校验值为准，失败时输出目录可能仍有旧产物。默认临时 RSA 测试签名每次不同，仅用于验收。测试私钥随临时目录清除。

```bash
bt="$ANDROID_HOME/build-tools/35.0.0"
apk=native/artifacts/ledger.apk
"$bt/apksigner" verify --verbose --print-certs "$apk"
"$bt/zipalign" -c -p 4 "$apk"
"$bt/aapt" dump badging "$apk" | head
sha256sum "$apk"
```

在自己的设备上侧载已核实的包，首次以普通账号登录。账号由后台管理员分配。手机浏览器与原生应用各自登录。应用只向编译时源发送业务请求，禁用 HTTP 和自动重定向。会话使用 Android Keystore 加密，绑定目标源，普通会话最长 30 天。换域名需要重新构建和登录，旧域名会话不可迁移。迁移前先在旧站退出或撤销票据。

## 三、长期签名

在受信任的本地编译机创建并妥善备份单密钥 PKCS12。正式私钥与密码由部署者长期保管，不进仓库、聊天、CI 日志或源码包。创建命令仅首次执行，已有正式签名时使用原密钥。库密码和密钥密码须相同。

```bash
umask 077
mkdir -p "$HOME/.ledger-signing"
export SIGN_STORE="$HOME/.ledger-signing/ledger.p12"
keytool -genkeypair -keystore "$SIGN_STORE" -storetype PKCS12 \
  -alias ledger -keyalg RSA -keysize 3072 -validity 10000
```

保持上节的 ANDROID_HOME 和 APP_ORIGIN。每次构建时用子 shell 读取密码，退出后不保留在当前 shell。不要开启命令跟踪。

```bash
(
  export SIGN_STORE="$HOME/.ledger-signing/ledger.p12"
  test -r "$SIGN_STORE" || exit 1
  read -rs -p '签名库密码 ' SIGN_PASS
  echo
  export SIGN_PASS
  bash native/build.sh
)
```

核对签名证书和上一版一致。正常更新应保持包名和签名并递增 `native/AndroidManifest.xml` 中的 versionCode，按需修改 versionName。原测试签名已丢失或切换正式签名时须先确认账目已同步，再卸载旧原生包并重新安装。卸载清除本机未提交草稿和加密凭据，不删除服务器账目。

## 四、隔离构建验证

```bash
node native/tests/origin.mjs
bash native/tests/build-origin.sh
```

上述检查在临时目录用保留示例域名构建两次，分别验证临时签名和指定签名库流程，检查产物内地址并清除测试密钥。不会访问示例站点。

`bash native/build.sh qa` 仅用于隔离测试，由测试脚本提供 ROOM_TLS_DIR/ca.pem。该包名为 top.visail.flat.qa，仅使用回环 HTTPS 测试源和临时 CA，包含自动测试控制器。不要分发或连接生产环境。完整测试见[复核记录](../docs/verification.md)。
