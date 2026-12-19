# Spliit 合租账本

自托管的多人 AA 账本，适合室友记录共同开销、每月核对账目，再按需合并几个月一起结算。

## 可以做什么

- 管理员创建账号、分配账本和归档。成员只看获分配的账本，知道链接也不能加入。
- 记录人民币支出，选择付款人和参与者，按人数或任意整数份数分摊。原生 Android 支持分类、计算器、流水筛选和统计。
- [个人常用分摊](docs/presets.md)按账本保存。可一键套用房租比例或水电均分，调整本笔不会修改原方案。
- Android 流水页支持[组合搜索与对账 CSV](docs/reconcile.md)，可按付款人、金额、说明或备注核对。
- Android 支持[固定账单](docs/monthly.md)。房租、网费可以预设金额，水电费可以到期再填。草稿经成员确认后才计入账目。
- 北京时间每月 1 日 00:05 生成上月对账快照。月底不用付款。成员随时预览并发起结算，核实转账和到账后各自确认。系统只记录状态，不代付。
- Android 支持[结算通知和批次详情](docs/settlement-notices.md)。站内通知保存在自己的服务器，可按需开启系统提醒。
- 可选微信或支付宝截图识别，默认关闭。Android 支持[识图分类与手动修正](docs/release-1.6.md)，发送识别和最终入账分别由用户确认。

## 架构

浏览器、PWA 和原生 Android 通过同一个 HTTPS 地址访问 Node.js 服务。网页与管理后台由服务端提供，客户端统一使用 `room/server.mjs` 的 JSON API。PostgreSQL 保存账目、成员、会话和结算快照。服务启动自动迁移并补跑月报。单实例部署即可，无需额外定时容器。

## 快速开始

以下步骤只用于**全新安装**。已有账本先看[备份与升级](UPGRADE-1.1.md)，保留原项目名、卷和环境文件。

1. 准备 Docker Compose v2、长期使用的 HTTPS 域名及反向代理。在源码根目录执行

   ```sh
   umask 077
   test ! -e .env && cp room.env.example .env
   openssl rand -hex 32
   openssl rand -hex 32
   ```

2. 用私密编辑器填写 `.env`。两次随机输出分别作为 `DB_PASSWORD`、`ADMIN_PASSWORD`，另填管理员名 `ADMIN_LOGIN` 和手机实际访问的 `APP_ORIGIN`，例如 `https://ledger.example.com`。示例域名须替换。不要提交配置或分享密钥。
3. 启动并检查服务

   ```sh
   docker compose config -q
   docker compose up -d --build --wait
   curl -fsS http://127.0.0.1:3000/health
   curl -fsS http://127.0.0.1:3000/capabilities
   ```

4. 将专用 HTTPS 主机名转发到应用。用浏览器打开该域名下的 `/admin`，创建普通账号和账本并分配成员。用户访问网站根路径，首次登录修改临时密码。后台可选自定义入口。
5. 手机浏览器可直接使用。需要独立应用时，按[Android 编译指南](native/README.md)用同一 `APP_ORIGIN` 构建。

## 文档

| 任务 | 指南 |
| --- | --- |
| 新装 NAS、环境变量、权限、识图与验收 | [服务端部署](docs/deployment.md) |
| 同宿主机或独立容器接入外网、旧 TWA 关联 | [HTTPS 和 Cloudflare Tunnel](android/network/README.md) |
| 旧库备份、恢复演练、升级、月报和结算规则 | [升级指南](UPGRADE-1.1.md) |
| Android SDK、构建、签名与更新 | [原生客户端](native/README.md) |
| 构建和隔离测试 | [复核记录](docs/verification.md) |

## 来源

基于 [Spliit](https://github.com/spliit-app/spliit/tree/f293974bb3f0da063c1ced76a4abeb48eddee1e3)，保留 Sebastien Castiel 和贡献者的 [MIT 许可证](LICENSE)。沿用上游数据模型、分摊算法及部分前端组件。本项目的 Compose 只运行合租版服务，旧 Next.js 页面和公开编辑接口未启用。[上游说明](README.upstream.md)供追溯。请勿将公开版数据库直接连接到合租版，公开版缺少本项目的账号归属关系。
