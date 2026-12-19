# 合租账本 1.6 升级和验收

## 使用变化

- [固定账单](monthly.md)到期只生成草稿。核对实际金额、付款人和参与人后再入账。
- [流水搜索与 CSV](reconcile.md)可按日期、金额、付款人和备注对账。[个人分摊方案](presets.md)按账号与账本隔离。
- [实际结算与通知](settlement-notices.md)和月报分开。月报不催款。发起批次才写站内通知，已读不代表确认。系统提醒需要用户开启，后台约每 30 分钟尝试检查，受省电、网络和强停影响，不能保证即时送达。
- Android 分享或选择截图后，先选账本、确认发送，再核对金额、分类、付款人和分摊，最后确认保存。识图仍默认关闭。开启后图片会发至配置的服务，沿用同一次请求，不额外请求分类或归档原图。
- 服务端只接受现有二级类别 ID，按类别去重后取最高分。最高分至少 0.75 且领先第二名至少 0.10 才建议。分数仅用于排序，并非概率。客户端再核对类别清单，允许更改，重复识图保留手选。无建议或旧服务端缺少字段时，需手选才能保存。

## 先升级服务端

1. 全新安装看[部署指南](deployment.md)。已有部署先按[备份与恢复](../UPGRADE-1.1.md)停写，保存原代码、镜像、.env、Compose 项目名、覆盖配置和 ledger 卷，用 pg_dump -Fc 备份，在隔离库恢复并核对账目、会话和月报。不要执行 docker compose down -v。
2. 保留原 APP_ORIGIN、数据库及管理员配置和 ADMIN_SLUG。沿用原项目参数执行 `docker compose up -d --build`。只运行一个应用实例。入口执行 Prisma 迁移并加载 room/schema.sql。从通用版 9bb4b5e 升级会增建 monthly_template、monthly_draft、split_preset、settlement_notice 及相关索引和约束。识图分类本身无额外迁移。不要手工重建历史账单。
3. 在本机和手机实际访问的 HTTPS 源检查 /health 和 /capabilities。用旧客户端检查已登录状态、账本、月报、记一笔测试流水并核对。出现异常时停止新写入，在隔离环境恢复原备份和旧代码，核对无误再切回，回滚前另存新增数据。
4. 旧 Android 可继续使用。要启用新界面，按[编译说明](../native/README.md)用相同 APP_ORIGIN 和原长期签名生成 Android 1.6（versionCode 7）。临时测试签名无法保证覆盖安装。新端连旧服务端可手选截图分类，但新功能依赖新版服务端。

## 兼容与复测

保持原 POST /api 和认证方式。mobileHome 的账本对象增补 pending、unread 和 latest，scan 增补可空的 suggestedKind，不改变原 kind 的“消费”语义。旧 APK 忽略新增字段。新操作详见各功能文档。

在专用 Linux 测试环境运行，使用隔离端口、临时 PostgreSQL 和合成数据，勿连接真机或真实服务。准备 Node 24、npm ci、PG_BIN（含 initdb 和 postgres 的目录），Web 测试另需 CHROMIUM 和 certutil。Android 需按编译说明准备 SDK，另装 emulator 和 API 30 x86_64 系统镜像，在 ANDROID_HOME/avd 准备名为 Room 的 AVD。兼容测试需 Git 对象 9bb4b5ee1a346d6da8a8e08eae9dc6b6c06c970d，可在含该提交的仓库中解压新版源码运行。

```bash
set -e
for suite in normal notices presets web compat; do
  bash native/tests/env.sh "$suite"
done
bash native/tests/build-origin.sh
```

compat 从原提交导出未改业务的 QA 客户端与旧服务端，先写入旧库，再用同库启动新版核对会话、账本、月报与结算。最后切回旧服务代码验证新版截图降级，使用的仍是隔离测试库。仅测试包信任一次性本地测试 CA。模拟识图验证协议和选中行为，不能据此推算真实识别准确率。
