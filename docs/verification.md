# 可配置服务地址的复核记录

基线为 visail/spliit 的 native-ledger 提交 `a9397edcdac0d346cb9456b1b3cd16c88a6ee823`。测试在独立 Linux x86_64 云环境完成，未访问任何实际账本、生产域名、NAS 或 Cloudflare 配置。仓库不附带指向部署者站点的 APK。

## 构建

实测 OpenJDK 21.0.13.1、Node.js 24.24.0、npm 11.21.3、Android SDK Platform 35 revision 2、Build Tools 35.0.0。构建说明见 [Android 指南](../native/README.md)。本次从干净的 Git 源码导出目录执行以下检查，未依赖未跟踪的 Flavor.java 或任何部署配置。

```bash
node native/tests/origin.mjs
bash native/tests/build-origin.sh
java -m jdk.compiler/com.sun.tools.javac.Main -d native/artifacts/test \
  native/src/Maths.java native/src/Policy.java native/tests/MathTest.java native/tests/PolicyTest.java
java -ea -cp native/artifacts/test top.visail.flat.MathTest
java -ea -cp native/artifacts/test top.visail.flat.PolicyTest
```

- 正式构建入口拒绝未设置、明文、带凭据、非根路径、查询、片段、越界端口。解析器另测空地址、数值地址别名、点路径、反斜杠、空白和引号等。正式构建不接受本地 HTTP。
- 从 `HTTPS://LEDGER.Example.com:443/` 得到 `https://ledger.example.com`。再构建 `https://rent.example.org:8443`，保留非默认端口，第二份 DEX 不含第一份地址。两份均核对 /api 和 /capabilities 地址、应用包名、v3 签名和 zipalign，未嵌入 QA 登录路径。两次仅使用临时生成的本地测试密钥，分别走默认签名和指定 PKCS12 流程。未连接示例域名。
- JVM 金额运算、月份边界、闰日、冲销、图片签名和 2 MiB 上限断言通过。旧 TWA 的默认关联列表为空，原生应用无需关联文件。

## 隔离回归

只在无生产环境变量、真实用户数据及个人手机的测试机执行。准备 Node.js 24、npm 11、OpenSSL、NSS certutil、Chromium 和含 initdb、postgres 的 PostgreSQL 工具目录。使用非 root 用户，保证 3000、3077、3443 和 5456 端口空闲。本次复用已装的锁定依赖，隔离数据库工具为 PostgreSQL 19.0。

```bash
export CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1 DO_NOT_TRACK=1
npm ci --no-audit --no-fund
export PG_BIN=/absolute/path/to/postgresql/bin
export CHROMIUM=/absolute/path/to/chromium
bash native/tests/env.sh
bash native/tests/env.sh web
```

测试脚本创建一次性 PostgreSQL 库、临时 CA 和回环 HTTPS 代理。两组测试通过。包括旧数据保留、成员隔离、归档恢复、旧管理入口关闭、会话撤销、跨月合并、并发去重、尾差、冲销与结算。Chromium 回归输出 15 项通过，覆盖管理员和普通用户页面、登录复用、Origin 保护、截图分享与模拟识图、转账及本人确认。视觉服务为本地模拟，未调用付费接口。

原生冷启动测试需要独立空白 Android 11 x86_64 AVD，名称 Room，位于 ANDROID_HOME/avd。安装 SDK emulator 和 platform-tools 后运行

```bash
BATCH_QA=1 bash native/tests/env.sh emulator
```

## 未验证范围

Compose 仅做 YAML 静态检查，核对变量、应用回环绑定、PostgreSQL 卷和数据库不映射主机端口。云端没有 Docker，未运行 Compose 的 PostgreSQL 17 镜像、实际 NAS 恢复演练、完整旧 roommate 到本版的原地升级、真实手机、正式证书、外网代理或旧 TWA 域名关联。部署者应先在隔离副本按[升级指南](../UPGRADE-1.1.md)复核。
