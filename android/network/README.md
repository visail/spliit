# 手机在外访问合租账本 · 默认 Tailscale Funnel

先判断网络。家宽没有公网 IPv4、在 CGNAT 后面，通常仍有内网连接和出站能力。以下方案均不要求在家用路由器做公网端口转发。若 NAS 完全没有网络，先恢复联网。若只有同网可达、不能上网，可在同网且可访问 NAS 的代理机运行隧道客户端，仅允许该代理访问专用账本端口，跨不可信链路另加 TLS 或 VPN。NAS 和代理机之间也没有可用路径时无法外网访问。

## 正式方案 · Tailscale Funnel 快速开始

公网 HTTPS 443 → NAS 宿主机上的 Tailscale → `http://127.0.0.1:3000`。手机不需要加入 tailnet。公网访客能打开登录页，账本数据仍受应用登录、成员资格和结算角色限制。Funnel 发布权限只管谁能开通公网入口，不能用来限制公网访客。只发布账本，禁止转发 NAS 管理面、其他应用、Docker 控制端口或 PostgreSQL。不要在路由器额外开放 3000、5432 或管理端口。

1. 在专用 NAS 节点启用 MagicDNS 与 HTTPS 证书，固定节点名和 tailnet DNS 名。由管理员将专用标签 `tag:ledger` 仅分配给该节点。在现有策略的 `nodeAttrs` 数组中合并 `{"target":["tag:ledger"],"attr":["funnel"]}`，保留无关策略。检查并收窄任何覆盖全体成员的 funnel 授权，包括首次启用向导可能添加的规则。下方 Serve 的 grants 示例不用于限制 Funnel 访客。
2. 按根目录说明备份并更新本分支服务端。用控制台显示的完整节点名预填 `APP_ORIGIN=https://节点名.实际尾网名.ts.net`，替换整个示例域名。先检查本地健康状态和现有转发。同一节点同一端口不能同时使用 Serve 和 Funnel；若 443 已被占用，先核对并单独停用冲突配置，避免误公开已有服务。
3. 以下命令仅适用于 Tailscale 直接运行在 NAS 宿主机、账本绑定宿主机回环 3000 的情况。最后两行会开通并核对持续运行的公网入口，只在确认前两项后执行。

```sh
curl -fsS http://127.0.0.1:3000/health
tailscale serve status
tailscale funnel status
tailscale funnel --bg 3000
tailscale funnel status
```

4. 核对输出中唯一预期的公网 HTTPS 443 目标为本机账本。将实际固定 HTTPS 源原样填到 APP_ORIGIN 和 APK，省略默认端口，不含末尾斜杠或路径。如有改动，在项目根目录执行 `docker compose up -d --build` 并复查。完成文末测试后再正式使用。
5. 若 Tailscale 在独立容器中，回环指向容器自身，不能照抄上述宿主机命令。优先改用宿主机安装，或将专用代理与 Tailscale 放在同一网络命名空间，让代理仅在该命名空间的回环端口监听，通过隔离网络仅连接账本应用。先在该命名空间验证回源，切勿把数据库加入入口网络或改绑所有网卡。

参考 [Funnel 功能与权限](https://tailscale.com/docs/features/tailscale-funnel) 和 [Funnel 命令](https://tailscale.com/docs/reference/tailscale-cli/funnel)。

## 通用设置

按根目录 README 初始化。保留默认 Compose 的数据库私有网络和应用回环绑定。对外使用稳定、独占的 HTTPS 域名，避免把管理面板、其他网页和账本放在同一源。比如手机实际打开 https://ledger.example.com/，则 .env 写 APP_ORIGIN=https://ledger.example.com，APK 也填这一项。默认 443 省略，其他端口须写上。不要写路径、临时测试域名、内网回源地址。改配置后在项目根目录执行 docker compose up -d --build，核对健康状态。若 NAS 已占用 3000，可改 APP_PORT 并同步修改代理目标。

反向代理保留浏览器 Origin、Cookie、Set-Cookie、请求长度和 Content-Type。不要伪造 Origin，也不要按代理身份头登录。全站关闭 CDN/代理缓存，特别是 /api、认证响应和上传。禁止记录请求体、Cookie 或模型响应，限制请求体约 3 MB 和登录频率。账本仍需登录，邀请单次有效 24 小时。反向代理及隧道管理员可能看到其终止 TLS 的明文内容。

## 备选一 · 仅私网访问的 Tailscale Serve

1. 选一台可信、长期在线的专用节点。推荐 Tailscale 装在 NAS 主机网络命名空间内，先在 NAS 上 curl -fsS http://127.0.0.1:3000/health。若使用容器，容器的 127.0.0.1 通常指向自己，须让隧道节点与应用共享隔离网络命名空间，或使用只能访问该应用的专用代理。切勿为了方便监听所有网卡。
2. 启用 MagicDNS、HTTPS 证书和设备审批，室友用各自账号加入并仅批准指定设备。给服务节点分配 tag:ledger。参照 grants.example.json 合并访问策略，替换示例账号，保留管理员必要权限。授权具有累加性，移除覆盖这些用户或目标的默认全放通规则。只允许室友到该标签 TCP 443，不授权 NAS 子网、SSH、数据库或控制台。如果主机 443 已承载管理面板，先隔离到单独节点，不能把管理面板暴露给室友。设备丢失及时撤销设备并审查组成员。
3. 确认没有既有 Serve 服务冲突后，在服务节点运行以下命令。改用私网方案前先关闭同端口的 Funnel，并确认公网已不可达。检查输出的 HTTPS 名称，在配置和 APK 中使用这一固定源，勿随意改机器名。

```sh
tailscale serve status
tailscale serve --bg --https=443 http://127.0.0.1:3000
tailscale serve status
```

4. 室友手机安装并登录 Tailscale，连接后再开 APK。APK 本身不包含 VPN。离开私网应无法访问。详见 [Serve 文档](https://tailscale.com/docs/reference/tailscale-cli/serve) 和 [Grants](https://tailscale.com/docs/reference/syntax/grants)。

## 备选二 · 不装手机 VPN · VPS 上 Caddy 加 WireGuard

此项产生公网入口，任何人都可能访问登录页，需要及时更新、限制请求频率和监控。使用自己管理的 VPS，将账本域名解析到 VPS。示例 Caddyfile 需替换域名，使用支持 request_body 的新版 Caddy，校验配置后再启用。VPS 仅为账本开放 HTTPS 443，按证书验证方式决定是否需临时或持续开放 80。另允许 WireGuard UDP 51820，不公开 3000、5432 或 NAS 管理端口。

- 对照 vps.conf.example 和 nas.conf.example 在两端本机各自生成密钥，只交换公钥，私钥保留本机并限制文件权限。示例网段不得与现有网络相交。NAS 主动向 VPS 发起连接，保持 NAT 映射。隧道只配置对端 /32，不给 VPS 整个 LAN 路由。参考 [WireGuard Quick Start](https://www.wireguard.com/quickstart/)。
- NAS 启动 wg0 后配置防火墙，隧道上只允许来自 10.77.0.1 到 10.77.0.2 的 TCP 3000，拒绝隧道其他访问。Docker 转发路径也须过滤，按实际防火墙后端配置 DOCKER-USER 或对应转发链，不能只检查 INPUT。核对规则后从项目根目录用下列命令显式添加 WireGuard 地址绑定，日常重启也带同一组文件。默认开发模式不变。

```sh
docker compose -f compose.yaml -f android/network/compose.wg.yaml config --quiet
docker compose -f compose.yaml -f android/network/compose.wg.yaml up -d --build
```

- VPS 本机确认能访问 http://10.77.0.2:3000/health，再用主机上的 [Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) 转发专用域名。VPS 终止 TLS，后半程在加密隧道中。代理不能依赖提交的身份头进行授权。检查 DNS 和证书续期。彻底停用此方案时移除额外端口绑定和隧道。

## 备选三 · 花生壳 · 内网穿透 → HTTPS 映射

使用已开通 HTTPS 映射和有效证书的固定域名。仅配置 DDNS 无法解决 CGNAT。先让花生壳客户端在线，选择「内网穿透」中的 HTTPS 映射，外网固定域名 443 指向账本内部 HTTP 服务。只有客户端与应用回环地址实际互通时才填 127.0.0.1 和 3000。客户端在其他容器可用专用网络中的账本服务名与端口，在同网其他机器则使用仅允许该客户端的受限目标地址，避免跨不可信网络明文回源。严禁指向 NAS 登录面板或数据库。

APP_ORIGIN 和 APK 均填外部 HTTPS 源。此方式在厂商侧终止 TLS，入口通常公网可达，信任范围比 Tailscale Serve 更大。核对套餐带宽、流量限额、请求体限制、超时、Cookie 和 Origin 透传及是否增加中间提示页。仅用合成图试传。参阅[官方设置教程](https://service.oray.com/question/8156.html)和[端口映射排错](https://hsk.oray.com/news/63427.html)。

也可评估 Cloudflare Tunnel 固定主机名，禁用缓存并检查访问策略与 WebView 的兼容性。厂商侧终止 TLS，不保证中国大陆网络可用性。

## 移动数据验收 · 更新配套服务端后使用测试账本

- [ ] 关 Wi-Fi，在移动数据上访问指定 HTTPS 源，证书链、域名、端口均正确，无重定向到管理面板。Funnel 模式关闭手机 VPN，确认公网可打开登录页，未登录看不到任何账本，退出后重新打开也不能读取旧账本。仅 Serve 备选模式分别验证批准设备能访问、未授权设备和断开私网后不可访问。
- [ ] 代理无需改写 Origin，登录后 /api 正常，Cookie 为 Secure、HttpOnly、SameSite=Strict。退出后返回登录页。另一个账号看不到未加入账本。检查没有缓存前一用户页面或记录敏感日志。
- [ ] 邀请只用一次，两个手机各自登录，分别新增并刷新。另用未加入的账号验证账本隔离。测试月结后由付款人标记已转，收款人确认到账，核对其他成员不能代确认，所有款项到账后才结清。
- [ ] 用合成 PNG 测试系统分享与相册选择，先取消，再明确同意识别，核对独立保存确认。测试接近 2 MiB 的文件、超限拒绝、断网后重试、重复图和模型关闭状态。检查代理无 413 或异常超时。
- [ ] 核对端口配置及防火墙，仅开放所选入口，管理面、数据库和代理回源端口没有公网映射。定期撤销离组账号和设备权限。
- [ ] 本次仅交付配置示例，未开通或连接任何隧道、域名和 NAS。
