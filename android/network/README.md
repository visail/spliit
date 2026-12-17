# Cloudflare 命名 Tunnel 与账本域名

正式地址固定为 https://ledger.example.com 。在 .env 中写 `APP_ORIGIN=https://ledger.example.com`，不带尾斜杠、端口或子路径。这里使用 Cloudflare Tunnel。历史 Tailscale 与 VPS 示例不用于本次部署，切勿同时开启多条公网入口。

## 上线顺序

1. 先备份数据库并更新本分支的配套服务端。已有 roommate 安装保留原项目目录、数据库卷、管理员名和凭据。不要把测试库或生产 .env 打包。以同宿主机默认端口为例，执行根目录 Compose 命令后检查以下本地端点。

```sh
curl -fsS http://127.0.0.1:3000/health
curl -fsS http://127.0.0.1:3000/.well-known/assetlinks.json | cmp - room/assetlinks.json
```

2. 使用长期的命名 Tunnel。cloudflared 与账本运行在同一 NAS 宿主网络时，只配置一个专用公网主机名 ledger.example.com，服务类型 HTTP，回源 `http://127.0.0.1:3000`。Tunnel 从 NAS 出站，无需公网 IPv4、家用路由端口转发或将 NAS 管理服务发布到互联网。固定 HTTPS 域名由 Cloudflare 终止 TLS，选择此模式须接受厂商能够处理解密后的请求。不要提供或上传 Tunnel token。
3. 独立容器的 127.0.0.1 指该容器自身。应将 cloudflared 与 app 加入仅二者可用的专用 Docker 网络，目标改用 `http://app:3000`，不要把 db 加入该入口网络。原 app 与 db 的内部数据库网络必须保留。或让 cloudflared 与 app 共享网络命名空间并先在其中验证回环。不要映射 PostgreSQL，不要添加 NAS 管理面、Docker、SSH 或泛域名路由。若 NAS 完全不能联网，需要先恢复网络或由能安全访问账本的专用代理机出站。
4. 禁用该主机的边缘缓存、请求体采集、脚本改写和响应注入。尤其禁止缓存 /、/api、/admin、/admin/api、/share、/sw.js、登录响应和图片。保留请求 Origin、Content-Type、Cookie、Set-Cookie，不重写 Origin，不以 Cloudflare 身份头替代应用鉴权。允许约 3 MiB 的 JSON 请求以容纳 2 MiB 图片及编码。对登录路径设合理频率限制，严禁记录认证头、原始请求或模型返回。Access 可进一步限制 /admin 和 /admin/*。
5. 浏览器验证需要精确路径 `/.well-known/assetlinks.json` 直接匿名 GET 返回 HTTP 200、application/json 和当前安装包的证书摘要。若启用 Cloudflare Access，单独对这一条精确路径设更具体的公开例外，并确保 WAF、机器人检测、验证码、跳转和缓存均不拦截该文件。不要放行整个业务域名或 API。全站强制 Access 交互也可能拦截分享 POST，优先先对后台单独保护。严禁用忽略证书或跳过验证的浏览器开关。
6. 只读核验，以下命令不跟随重定向。按实际发布内容核对响应，若代理只改变 JSON 排版可解析后比较。

```sh
curl -fsS -D - https://ledger.example.com/.well-known/assetlinks.json -o /tmp/ledger-dal.json
cmp /tmp/ledger-dal.json room/assetlinks.json
```

出现 404 说明文件未送达；返回 HTML 或 3xx 时检查 Tunnel 回源、Access 与重写规则。先修复路径再测试 TWA。浏览器可能短期缓存验证结果。未通过时浏览器可能显示地址栏或退回普通标签页，不能当作已经验证全屏。

## 移动数据验收清单

- [ ] 关闭 Wi-Fi，核对 HTTPS 证书链、域名、DAL、PWA 清单和 Service Worker。首次直接打开 APK 并完成登录后再分享。
- [ ] 通过浏览器 /admin 另行登录，创建两名测试用户、两个账本并逐一分配。检查普通用户无后台入口，无法调用管理 API，未分配的账本不可见。
- [ ] 首登改密，关闭再打开 APK、切换到系统分享、重启服务后确认登录仍有效。管理员移除一本后仅剩另一本可用。退出、停用和注销会话后不能再访问。
- [ ] 仅用合成 PNG/JPEG/WebP 和模拟识图端点测试相册与微信、支付宝能否发起 Android 单图分享。检查未登录、首次启动、热启动、取消、超过两分钟、账号切换、断网和图片重复。识别前须确认账本，保存前须核对金额和分摊。确认无自动入账或隐私日志。
- [ ] 两人分别记账，核对结算单和仅本人可操作的已转、到账按钮；未结清时禁止移除相关成员。
- [ ] 通过本地配置确认数据库与管理面没有公网映射，测试完毕撤销测试账户。

参考 [Cloudflare 公网应用路由](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/) 与 [Access 策略](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/)。
