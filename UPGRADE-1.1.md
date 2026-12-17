# 已有账本升级与恢复

本指南适用于合租版。新装请看[服务端部署](docs/deployment.md)。先确认正在使用的代码、数据库和 Compose 项目。公开版 Spliit 与合租版的账号模型不同，不能直接套用本流程。旧 roommate 到当前代码的完整生产环境升级尚未演练，请先在隔离副本验证。

## 升级前检查

- 在原目录查看 `docker compose ls`、`docker compose ps`，确认数据库容器、PostgreSQL 主版本、**原 Compose 项目名**和 ledger 卷的实际名称。当前默认项目名 spliit-room。若原项目用 -p 或自定义覆盖文件，命令必须保持一致。数据库跨主版本迁移需另行规划。
- 加密备份原 .env、覆盖文件、管理员名、入口、旧镜像及旧代码。仍使用旧 TWA 时，在升级前从原部署保存并核实原有 Digital Asset Links，按照[网络指南](android/network/README.md)设置只读挂载。新源码默认空关联。原生 APK 与 PWA 不需要该文件。
- 保留原 DB_PASSWORD、ADMIN_LOGIN、ADMIN_PASSWORD、ADMIN_SLUG、镜像卷映射、APP_ORIGIN 和可选识图配置。若历史服务端没有 APP_ORIGIN，补充手机实际使用的 HTTPS 源，例如 `https://ledger.example.com`。不要直接覆盖旧 .env。可选随机入口只在首次主动启用时运行一次[初始化脚本](docs/deployment.md#可选的一次性后台初始化)。
- 准备维护窗口，停止写入。不要并行运行新旧服务，不要执行 `docker compose down -v`，不要直接在唯一的生产库试迁移。

## 备份

在原项目目录使用 Bash。将项目名替换为实际值，在同一终端操作。示例适用于原数据库、角色均为 room 的标准 Compose 部署。先完成一次恢复演练；正式切换时应再次停写并生成最新备份。

```bash
export PROJECT=spliit-room
export ROOM_ENV="$PWD/.env"
export BACKUP="$HOME/room-$(date +%Y%m%d-%H%M%S).dump"
(
  set -eu
  umask 077
  docker compose -p "$PROJECT" --env-file "$ROOM_ENV" ps db
  docker compose -p "$PROJECT" --env-file "$ROOM_ENV" stop app
  docker compose -p "$PROJECT" --env-file "$ROOM_ENV" exec -T db \
    pg_dump -U room -d room -Fc > "$BACKUP"
  test -s "$BACKUP"
  docker compose -p "$PROJECT" --env-file "$ROOM_ENV" exec -T db \
    pg_restore -l < "$BACKUP" > /dev/null
  sha256sum "$BACKUP"
)
```

备份失败时先恢复原服务并排查，不能继续升级。归档目录可读只证明文件可以解析。还须在独立库实际还原，验证账目。备份包含账户哈希、会话和财务数据，请保存在非项目目录，限制权限并另存加密副本。

## 恢复演练

在独立测试主机或完全隔离的项目中使用新代码。恢复用的项目名必须全新，数据库卷不得通过 external、固定 name 或绑定挂载指向生产。不要复用隧道、生产密钥或真实模型。使用独立私密环境文件，保留与原库相同的管理员登录名，使用新的测试数据库密码，设 VISION=0，回环端口 3001，APP_ORIGIN=http://localhost:3001 仅用于本机浏览器。不要让测试应用出网。以下命令假定已安全传入 BACKUP。

```bash
export DRILL="ledgerdrill$(date +%s)"
export DRILL_ENV=/absolute/path/to/private-drill.env
(
  set -eu
  drill() { docker compose -f compose.yaml -p "$DRILL" --env-file "$DRILL_ENV" "$@"; }
  drill config -q
  drill up -d --wait db
  drill exec -T db pg_restore --exit-on-error --single-transaction \
    --no-owner -U room -d room < "$BACKUP"
  drill exec -T db psql -v ON_ERROR_STOP=1 -U room -d room \
    -c 'TRUNCATE ticket, invitation'
  drill up -d --build --wait app
  curl -fsS http://127.0.0.1:3001/health
  curl -fsS http://127.0.0.1:3001/capabilities
  drill exec -T db psql -U room -d room \
    -c 'select count(*) from "Expense"' \
    -c 'select mode,count(*) from statement_aa group by mode' \
    -c 'select count(*) from transfer where received is null'
)
```

清理票据的 SQL 只用于隔离副本。若旧版没有这些表，先检查原结构和迁移脚本。对照原库的条数、金额、抽样快照、未付项、成员和归档状态。已有账户由恢复的数据决定，改环境文件不会重新设置它们的密码。演练通过后停止隔离项目，按数据保留策略安全清理演练副本。

## 正式升级

在新源码目录确认 PROJECT 和 ROOM_ENV 仍指向原部署。迁移原有网络或 TWA 覆盖文件，检查 `ps db` 确实列出原先健康的数据库。若为空，立即停止并核对项目名。只更新 app，保留 db 及其卷。

```bash
docker compose -p "$PROJECT" --env-file "$ROOM_ENV" config -q
docker compose -p "$PROJECT" --env-file "$ROOM_ENV" ps db
docker compose -p "$PROJECT" --env-file "$ROOM_ENV" up -d --no-deps --build --wait app
docker compose -p "$PROJECT" --env-file "$ROOM_ENV" ps
```

服务启动执行 Prisma 迁移和 room/schema.sql，并补跑月报。先按[验收清单](docs/deployment.md#三创建用户与验收)检查本机、外部 HTTPS 源、普通登录和权限。若从旧版本升级，应核对旧制月单的未付款状态。管理入口切换会撤销旧后台会话。刷新已打开的网页，再按[Android 指南](native/README.md)用同源、原签名和更高 versionCode 构建更新。旧客户端可能误读只有月报而无付款任务的状态。

升级失败时先停止写入，保留故障现场和新库备份。没有新增写入时，可在独立卷还原升级前备份，使用匹配的旧镜像与配置，验收后切换。已有新增流水时优先向前修复并核对差异，不直接回灌旧库或用旧代码打开已迁移的生产库。

## 月报与按需结算

- 每月 1 日北京时间 00:05 自动生成上月对账快照，重启可补跑。月报不发起付款，不要求当月确认，已经提前结算的费用仍会显示。报表金额固定，状态根据实际批次显示待结算、结算中或已结清，同月可有混合状态。
- 任一在组成员点“预览立即结算”，查看未被实际批次占用的全部流水笔数、日期范围、实付、应摊、净额和付款建议。按整数分复用原算法。确认前有新账或冲销则预览失效，需重新核对。相同请求重试返回原批次。发起不会自动转款，后续新流水可另开一批。
- 例如三个自然月两人均摊，第一月甲付 100 元，第二月乙付 40 元，第三月甲付 20 元。前两个月只出报表。第三个月合并结算，甲实付 120 元、应摊 80 元，乙向甲支付 40 元。乙标记已转、甲确认到账，甲乙还要各自确认本人账目，二者顺序可独立。净额为零但参加过的成员也要确认，完全未参与的人不用确认。零转账批次仍需参与者本人确认。
- 旧制月单保持原确认流程，无论未付、部分到账或已清，均不自动转入新批次。历史快照保持原样。每笔流水只能属于一份实际批次。批次锁定后无法撤销，发生错误用原 Web 冲销并补录。冻结前的冲销与原款一起净算，冻结后的冲销进入下一批，按原流水 ID 回放尾差。已出月报的补录保留交易日期，在首个未出账期间列示，不倒改报表。统计按交易日，报表按记账期间，结算转账均不计支出。
- 后台选择“删除（归档）”，确认并重新输入完整账本名。存在待结算费用或未完成批次时拒绝。归档保留成员、账单和审计，停止出报表，普通端不再返回该账本，恢复后继续按原成员权限使用并补跑月报。涉及未结事项的成员不能移除。停用账号保留债务，须恢复账号由本人确认。服务端立即拒绝越权访问，已打开界面约 30 秒轮询或手动刷新同步。
