---
name: solar-ecs-deploy
description: 按光伏 Agent 仓库的发布约定，通过阿里云 Workbench 检查、发布、验证或回滚现有 ECS 的 Web、微信网页和 Node 服务。
---

# 光伏 Agent 发布到现有 ECS

遵循用户本次要求和仓库 AGENTS.md。只做检查、打包、文档交接或开发环境迁移时，不改生产。生产环境位于阿里云北京区，公网入口为 https://fssolarhw.online 。使用原有 Workbench 配置，保留服务端的凭据、数据和证书。

## 连接和只读检查

1. 在可信、具有发布权限的环境中执行。原 Windows 安装可用 PowerShell 的 `Get-Command workbench.exe` 定位，也可检查 `C:\Program Files\workbench\workbench.exe`。Linux 需要同样支持 `exec`、`upload` 的已授权 Workbench CLI。使用 PATH 或将 `SOLAR_WORKBENCH_BIN` 设为可执行文件的绝对路径。设置 `SOLAR_ECS_INSTANCE_ID` 为从原发布配置核对过的实例 ID。不要从公网地址推断 ID，不要复制 Windows 会话缓存。
2. 在仓库根目录运行 `node .agents/skills/solar-ecs-deploy/scripts/check-target.mjs`。脚本仅检查 CLI、托管标记、当前目录、服务及本机健康接口。检查失败时先查明原因，缺少授权时保留原发布通道。不要将开发目录的 .env、口令或数据上传到生产。
3. 下文的目标参数为 `-i <已核对的实例ID> -r cn-beijing`。所有 CLI 调用检查退出码。若 Windows 在启动时拦截程序，检查 Code Integrity 事件 3077，保留系统安全设置。

## 选择改动并打包

- 列出本次修改和运行依赖，运行相关测试及 `npm test`。按显式相对路径清单打包，排除凭据、用户数据、开发工具和无关变更。微信网页与 Web 的同名脚本需要分别核对。
- 通过 Workbench 在服务器读取目标文件的原始字节 SHA-256，和此次改动所基于的版本比较。记录旧、新哈希和新增文件应不存在的条件。若线上有额外变化，先合并差异。若目标均为新版，直接验收。
- 在被 Git 忽略的 .deploy 子目录生成本次发布包、清单和脚本。可参考原电脑 .deploy 下的 publish.sh，逐项核实路径和回滚动作。不要复用历史包中的固定清单。用 `workbench upload <本地包> <远程包> <目标参数>` 上传到原发布配置指定的暂存目录，使用唯一版本路径。

## 发布、验证和回滚

1. 使用 `workbench exec <目标参数> --timeout 120 -c <远端命令>`。避免本地 shell 展开远端变量。先核对包哈希，再解到独立暂存目录。检查 /opt/solar-monitor/.solar-monitor-managed、current 的真实路径和清单中各文件的基线，拒绝路径越界及意外覆盖。
2. 替换前将原文件和权限备份至 /opt/solar-monitor/backups/，记录本次新增路径。在目标文件所在文件系统暂存并逐文件原子替换，保留服务账户读取权限。数据迁移须单独明确范围并备份。
3. Node 直接提供的静态文件通常无需重启。后端改动通过语法检查后重启 solar-monitor。先查服务器本机 HTTP，再从公网验证 /api/health、受影响入口及功能。比对静态响应与发布包的哈希。public/index.html 对应 /app/，public/simulator.html 对应 /manage/，微信页为 /wechat/index.html。
4. 验收失败则恢复本次备份，撤销本次新增且未被其他发布修改的文件。若还原后端须重新启动并复核。若中途失联，先查远端哈希、备份及服务状态再决定后续动作。报告验证范围、线上入口和实际备份位置。

## Codex Cloud 只读入口

在已绑定阿里云凭据的可信 Linux x86-64 云端任务中，可以运行 `python3 .agents/skills/solar-ecs-deploy/scripts/cloud-check.py`。脚本校验 Workbench 安装包，临时配置 CredentialsCmd，按已确认的实例指纹选定目标并调用 check-target.mjs。详见 docs/codex-cloud.md。只读检查不会上传或发布。
