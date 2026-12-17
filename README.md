# Spliit 合租账本

此分支提供合租账本服务端及 Tailscale Funnel 部署指南；Android 测试 APK 单独交付。新版识图增加发送确认和同账本截图去重。

基于 [spliit-app/spliit](https://github.com/spliit-app/spliit/tree/f293974bb3f0da063c1ced76a4abeb48eddee1e3) 的 roommate 分支，保留 Sebastien Castiel 和贡献者的 MIT 许可证与署名。原说明见 README.upstream.md，部署本分支请使用本页。

适合小型合租家庭。沿用上游 React Button、Input、Card、Tailwind 样式、图标、next-intl 消息、Prisma 迁移和 Group / Participant / Expense / ExpensePaidFor 表。room/ui.jsx 为专用简体中文页面，复用 src/lib/balances.ts 和 shares.ts。仅运行 room/server.mjs，旧 Next 页面、链接编辑、CSV 导出、tRPC、S3、公开识图和定时接口均不挂载。请使用全新数据库和独立域名，不直接接入旧公开实例或并行启动 next。当前没有迁移旧账本成员身份的工具。

## 快速开始 · Tailscale Funnel 公网入口

先按下节更新配套服务端，再按[手机外网访问指南](android/network/README.md)配置专用 NAS 节点。Tailscale 与应用在同一宿主机时，用 `tailscale funnel --bg 3000` 将公网 HTTPS 443 转到本机 `127.0.0.1:3000`，用 `tailscale funnel status` 核对。容器独立网络请先看指南。将实际固定 HTTPS 源同时用于 APP_ORIGIN 和 APK。手机无需安装 Tailscale，任何人可以访问登录页，账本仍要求登录和成员授权。正式记账前先用测试账本完成移动数据验收。

## 首次部署

需要 Docker Engine、Compose v2、可拉取 Node 24 与 PostgreSQL 17 镜像的 NAS。首次构建需联网安装依赖。进入源码根目录运行

```sh
umask 077
cp room.env.example .env
openssl rand -hex 32
openssl rand -hex 24
```

将两次输出分别填入 .env 的 DB_PASSWORD（仅用随机十六进制以免 URL 转义）和 ADMIN_PASSWORD。ADMIN_LOGIN 用 1–24 个汉字、字母、数字、下划线或短横线。APP_ORIGIN 写实际 HTTPS 站点源，包含非标准端口，不带路径。不要提交或分享 .env，限制 NAS 管理权限。管理员只在空库初始化，后续改环境变量不会重置密码，保持同一登录名。备份凭据，目前无自助找回、移交管理员或代确认。

```sh
docker compose config --quiet
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:3000/health
```

数据库只在 Compose 网络内，ledger 卷保存数据。应用默认只绑定 NAS 的 127.0.0.1:3000。默认由 Tailscale Funnel 转发到此地址。如另加反向代理，请保留 Origin、Cookie 和请求长度，限制请求体 3 MiB、禁用请求体日志及代理落盘缓存。仅需私网访问时可改用 Serve。建议代理按客户端限速。不要把数据库映射到公网。若只从本机或 SSH 隧道使用，可设 APP_ORIGIN=http://localhost:3000 并按该地址打开。Android Chrome 通过受信任的 HTTPS 访问，可添加至主屏幕，需联网，离线不缓存账本。

应用等待数据库健康后自动执行 prisma migrate deploy、room/schema.sql 和月结补跑。定时器与 Web 在同一进程，单实例即可。健康检查包含数据库读取与上次任务结果。Compose 的 restart 处理进程退出，持续 unhealthy 需检查数据库和容器日志。更新前备份，更新后重新运行 up 命令。不要执行 down -v。

## 使用与权限

- 管理员登录后创建账本，展开「账本和成员管理」生成 24 小时一次性邀请码，私下交给室友。新室友输入独立用户名、至少 12 位密码及邀请码。已有账户先登录再加入。邀请码即加入凭证，发错后请等其失效。每本最多 50 个历史成员。仅创建者可邀请，成员可读全组并代录组内实际付款人，明细保留录入者。退组前须结清本人的未确认转账和涉及自己的开放月份，账本所有者不能退出，已退账户不能自行重新加入该本。
- 仅人民币。金额 0.01 至 1,000,000 元，整数分存储。水电全填 1，日用品不参与者填 0，房租按任意正整数比填写，如 3、7 或 3333、6667，每人最多一百万份。日期按北京时间，限 2000 年起至今天。提交前核对，刷新查看他人最新记录。请求键与录入者联合去重，网络结果不明时先刷新核对，重新打开表单会生成新键。
- 密码使用随机盐 scrypt。会话 12 小时，HttpOnly、SameSite Strict，HTTPS 下 Secure，退出后服务端撤销。仅接受同源 JSON 写入，单实例每分钟最多 300 次 API、其中登录和加入合计 20 次，最多 64 个连接。适合互信小组，无实时推送和大数据分页。

## 结算口径

按 Asia/Shanghai（现代北京时间 UTC+8）自然月，数据库与进程使用 UTC。每月 1 日 00:05 起检查上月，每 15 秒轮询。启动时从创建月或最早补录月开始逐月补齐，空月也留记录。账本行锁串行化入账和出单，账本与月份联合主键，明细、整数分余额快照与转账建议在同一事务写入。按上游最大余数算法和原记录 ID 分尾差。净额为实付减应摊，正数应收。只记录转账，付款人标记已转后，指定收款人才能确认到账。两端身份固定，时间只写一次。无待确认转账才算完成。

- 未付始终留在原单，新单不重复滚入。确认不新增支出，原有 isReimbursement 也排除。旧单已付款或尚未付款都不会因更正自动抵销，按各单分别确认。
- 已封账月份补录保留原交易日，计入首个未封账月。原单快照原样保存。原录入人或所有者在「录入与更正」全额冲销并写原因，负数在当前月按原分摊和尾差反向入账，关联原 ID、人员、时间，不改旧单。部分退款或改错时再记正确净额，说明中注明原记录。冲销要求原付款和分摊成员仍在组内，退组前先处理退款。实际确认有误需双方线下核对，系统不提供撤回或伪造确认。
- 示例：1 月 A 付 100 元两人均摊，B 欠 A 50 元。2 月全额退款则 2 月 A 欠 B 50 元。1 月单即使未付也保持原状态。

## 可选截图识别

默认 VISION=0。启用需设置 VISION=1、VISION_KEY，并确认 VISION_URL 为可信 HTTPS 完整 Chat Completions 地址，VISION_MODEL 默认 deepseek-flash。重新运行 docker compose up -d。选择图片即同意将压缩图发往配置服务，其留存政策由该服务决定。请先遮挡姓名、账号、单号等。不会读取支付账户、自动入账或切换模型。仅接受单帧 JPEG、PNG、WebP，前端 2 MiB，服务端约 2 MiB、1200 万像素以内，去元数据并压缩至不超过 960×1280。应用不保存图片，仅保存摘要与扫描时间等，组内相同文件再次成功识别时提示，裁剪或重新编码可能绕过重复提示。每人每分钟 3 次、全站滚动 24 小时 60 次（含失败），并发 2，12 秒超时，最多 180 输出 token。

按 [视觉文档](https://api-docs.deepseek.com/guides/vision/) 与 [JSON 模式](https://api-docs.deepseek.com/guides/json_mode/) 使用 base64 image_url 和 json_object。只接纳符合结构、状态、类型、金额和日期要求的成功消费。模型可能误判，不能作为支付凭证，务必人工核对。异常时手填。应用不记录图片、密钥、单号或模型响应。只验证了合成图与模拟协议，未发送真实图片或调用付费接口。

## 备份和恢复

定期在私有目录备份，另存加密副本，保护会话和密码哈希。恢复到独立空卷、同版代码的新项目，使用原管理员名称，避免覆盖生产数据。示例在原目录执行，恢复项目使用不同端口并单独配置访问源。

```sh
umask 077
docker compose exec -T db pg_dump -U room -d room -Fc > room.dump
docker compose exec -T db pg_restore -l < room.dump > /dev/null
docker compose -p roomrestore up -d --wait db
docker compose -p roomrestore exec -T db pg_restore -U room -d room --no-owner --exit-on-error < room.dump
docker compose -p roomrestore exec -T db psql -U room -d room -c 'TRUNCATE ticket, invitation'
APP_PORT=3001 APP_ORIGIN=http://localhost:3001 docker compose -p roomrestore up -d --build
```

核对历史账单、未付和最近明细后再切换反向代理。恢复演练时勿对外开放。

## 开发验证

用 Node 24、npm 11、独立空测试库和 Chromium。仅对一次性测试库设置 POSTGRES_PRISMA_URL，清除 POSTGRES_URL_NON_POOLING，测试占用 3000 和 3077 端口。切勿指向正式数据库。

```sh
npm ci
npm run build
node_modules/.bin/prisma migrate deploy
ROOM_TEST=disposable CHROMIUM=/usr/bin/chromium node --import tsx room/test.mjs
```

云端通过 PostgreSQL 19 beta 临时进程、390×844 Chromium 独立会话和本地模拟 API 测试。覆盖同时提交、重复请求、跨组拒绝、跨月和尾差、00:05 边界、启动补跑、两阶段确认、部分结清、退组、截图失败和重复图。数据库停启后复核最终 6 条入账、4 张账单、3 笔到账。Compose 文件通过 compose-spec JSON Schema；云端缺少 Docker，未验证镜像启动、PostgreSQL 17 容器、NAS、备份恢复演练、安卓真机安装或真实 API。
