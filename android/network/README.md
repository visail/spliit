# 账本 HTTPS 入口与 Cloudflare Tunnel

使用一个长期专用域名。例如外部地址是 `https://ledger.example.com`，则服务端环境文件和 Android 编译时的 APP_ORIGIN 都填这个源。防火墙只允许预期网络路径。Cloudflare 命名 Tunnel 由内网主动出站，适合没有公网 IPv4 的 NAS。Cloudflare 边缘会终止 TLS，须接受其处理解密请求。也可用自管 HTTPS 反向代理。

## 选择正确的回源地址

- **cloudflared 在 NAS 宿主机运行**。公网主机名只绑定账本域名，服务类型 HTTP，目标 `http://127.0.0.1:3000`。若修改 APP_PORT，目标端口同步修改。保持 app 的回环绑定。
- **cloudflared 是独立容器**。容器内的 127.0.0.1 指向它自身。可先建立专用网络，再将 app 和该隧道容器持久加入这个网络。回源使用 `http://app:3000`，容器内部端口固定为 3000。不要把 db 加入隧道网络。

例如先执行一次 `docker network create ledger-edge`，将下列内容保存为项目目录下的 `compose.override.yaml`，已有覆盖文件时合并。将 cloudflared 所在 Compose 项目也接到同名 external 网络，保留它所需的出站连接。用 `docker compose config -q` 校验后重建应用。保留 app 的 default 网络以连接数据库。

```yaml
services:
  app:
    networks: [default, edge]
networks:
  edge:
    external: true
    name: ledger-edge
```

只转发账本。不要放通 NAS 管理面、SSH、Docker 或 PostgreSQL。不要把隧道令牌写入仓库。如果 NAS 完全离线，须先恢复网络或使用能够安全访问应用的代理机。该目录其余 WireGuard 和 Caddy 文件为历史独立示例，不属于默认 Compose。

## 代理验收

1. 保留客户端 Origin、Cookie、Set-Cookie、Content-Type 和请求长度。不开跨域，不用身份头代替应用认证。不要重写 Origin。允许至少 3 MiB JSON 请求以容纳图片编码。
2. 禁用该主机的边缘缓存、脚本注入及认证请求体日志。不要记录 Cookie、图片、模型返回、密钥或管理路径。可为管理入口和所有子路径配置仅允许管理员的 Cloudflare Access 策略。全站交互式登录墙可能阻断原生 API 和分享。
3. 分别核对[本机和公网端点](../../docs/deployment.md#二启动与接入)，再用手机移动网络完成普通用户登录、切换账本、分享取消、记账、结算和退出。

## 旧 TWA 的可选关联

原生 Android 与普通浏览器无需 Digital Asset Links。默认 `room/assetlinks.json` 为 `[]`，不授予任何应用关联。**仍使用旧 TWA 的实例请在升级前保留经核实的关联文件**，否则旧 TWA 可能退回带地址栏的浏览器。不要直接复用其他部署的测试证书。

用 `apksigner verify --print-certs 已安装版本.apk` 核对实际签名 SHA-256，用 `aapt dump badging 已安装版本.apk` 核对包名。应用商店重签时以实际安装证书为准。保留或生成 JSON 数组，每个目标只写 `relation: ["delegate_permission/common.handle_all_urls"]` 和 `target` 对象，其字段为 `namespace: "android_app"`、实际 `package_name` 及 `sha256_cert_fingerprints` 数组。指纹用冒号分隔的 32 个十六进制字节。文件只含公开关联信息。

将审核通过的文件保存在仓库外，确保容器内 node 可读，在上述覆盖文件的 app 下增加只读挂载，并重建服务。文件须预先存在。

```yaml
services:
  app:
    volumes:
      - /absolute/path/to/assetlinks.json:/app/room/assetlinks.json:ro
```

对 `/.well-known/assetlinks.json` 单独允许公开 GET，检查外部返回 200、application/json、正确包名及证书，无跳转、登录或验证码。不要放开整个管理路径。服务启动时读取文件，更换后须重启。旧 TWA 的签名和验证不参与原生 APK 构建。
