---
name: solar-ecs-deploy
description: 按光伏 Agent 仓库的发布约定，通过阿里云 Workbench 检查、发布、验证或回滚现有 ECS 的 Web、微信网页和 Node 服务。
---

# 光伏 Agent 发布到现有 ECS

遵循用户本次要求和仓库 AGENTS.md。只做检查、打包、文档交接或开发环境迁移时，不改生产。生产环境位于阿里云北京区，公网入口为 https://fssolarhw.online 。使用原有 Workbench 配置，保留服务端的凭据、数据和证书。

## Codex Cloud 发布入口

在可信 Linux x86-64 环境中从仓库根目录执行。先用 `git status -sb`、`git fetch origin main` 和 `git log -1 --oneline FETCH_HEAD` 核对最新版本。云端工作分支可能落后于远端，有本地改动时保留原工作区，用独立 worktree 验证目标提交。仅修改本技能或交接文档无需更新 ECS。

- 云端绑定 `ALIBABA_CLOUD_ACCESS_KEY_ID` 和 `ALIBABA_CLOUD_ACCESS_KEY_SECRET`。脚本校验固定版本 Workbench 的 SHA-256，以临时 CredentialsCmd 配置连接北京区，并核对仓库记录的实例指纹。不要显示密钥、实例 ID、会话 ID、CLI 原始日志、签名 URL 或发布包内容。
- **只做检查**时运行 `python3 -B .agents/skills/solar-ecs-deploy/scripts/cloud-check.py`。它不上传、不重启，结束时释放本次会话。检查成功只证明可连接和服务健康。
- **实际发布**时直接使用 [cloud_workbench.py](scripts/cloud_workbench.py) 的上下文管理器。它已调用 `check-target.mjs`，无需先单独运行只读入口。将本次核对、传输、执行和验收放进同一个 `with`，避免每个子步骤都创建临时 HOME 和新连接。每次 `exec` 是独立 shell，显式指定目录，严格检查退出码和预期标记。
- 使用 `PYTHONPATH=.agents/skills/solar-ecs-deploy/scripts python3 -B .deploy/release.py` 运行本次自行编写的发布脚本。下例仅说明如何复用会话和暂存已审查的包，不能代替发布清单、备份、替换和回滚逻辑。

```python
from cloud_workbench import workbench

with workbench(wait_seconds=1800) as wb:
    root = wb.exec("readlink -f /opt/solar-monitor/current").strip()
    # 对照服务进程、运行目录和清单，核对每个文件的线上基线。
    # 仅在获准发布且清单通过核对后，传入本次唯一包名。
    # archive = wb.stage(".deploy/solar-<提交号>-<UTC时间>-<随机后缀>.tar.gz")
    # 然后在同一会话内解包、复核、备份、替换、验收，失败时回滚。
```

### Workbench 故障处理

| 现象 | 处理 |
| --- | --- |
| HTTP 403，`Forbidden.ResourceSessionLimit` | 活动会话达到上限。只读入口返回 75。发布脚本在指定等待时间内按 60、120、240 秒间隔重试只读预检，后续间隔保持 240 秒。首次云端发布曾等待约 24 分钟才恢复，释放时间不固定。不要重复创建 HOME、并发抢占、关闭他人会话或执行全局清理。 |
| `Forbidden.RAM`、`AccessDenied` 或实例指纹不符 | 停止并核对目标和授权。不要切换通道绕过授权。查询 ECS 终端会话历史与 Workbench 本地会话列表的权限不同。 |
| `upload to OSS` 且 `connection refused` | `wb.stage()` 优先调用 Workbench upload，仅在明确的 OSS 连接拒绝时使用当前会话的 exec 传输。每块 9000 个原始字节，Base64 编码，写前后核对偏移。分块内容可能进入命令审计记录，包中严禁包含密钥、环境文件或用户数据。 |
| 传输中断或超时 | 先查暂存目录。对同一份包再次调用 `stage()` 会校验已有完整包，或比较 `part` 长度及本地前缀 SHA-256 后续传。哈希不符、符号链接或状态不明时停止，查明原因，不强制覆盖。整包远端 SHA-256 通过后才返回路径。 |
| 预检后失联 | 不自动重放发布命令。重连后核对当前版本、已备份文件、服务状态，再决定继续还是回滚。退出上下文时仅关闭本次私有 HOME 内核对过的目标会话并停止对应 daemon，再清理临时目录。 |

离线回归测试运行 `python3 -B .agents/skills/solar-ecs-deploy/scripts/test_cloud_workbench.py`。测试用临时目录模拟传输，不访问 ECS。

## 聊天附件归档

按 [数据存储说明](../../../docs/data-storage.md) 使用 [archive_media.py](scripts/archive_media.py)。只归档用户发送且已满 30 天的聊天图片与视频，确认 Drive 的私有权限、父目录、大小及 SHA-256 后才可移除对应 ECS 原件。附件归档不发布应用，不重启服务。不得把媒体或网盘凭据混入发布包。

## 已配置 CLI 的手动检查

1. 在可信、具有发布权限的环境中执行。原 Windows 安装可用 PowerShell 的 `Get-Command workbench.exe` 定位，也可检查 `C:\Program Files\workbench\workbench.exe`。Linux 需要同样支持 `exec`、`upload` 的已授权 Workbench CLI。使用 PATH 或将 `SOLAR_WORKBENCH_BIN` 设为可执行文件的绝对路径。设置 `SOLAR_ECS_INSTANCE_ID` 为从原发布配置核对过的实例 ID。不要从公网地址推断 ID，不要复制 Windows 会话缓存。
2. 在仓库根目录运行 `node .agents/skills/solar-ecs-deploy/scripts/check-target.mjs`。脚本仅检查 CLI、托管标记、当前目录、服务及本机健康接口。检查失败时先查明原因，缺少授权时保留原发布通道。不要将开发目录的 .env、口令或数据上传到生产。
3. 下文的目标参数为 `-i <已核对的实例ID> -r cn-beijing`。所有 CLI 调用检查退出码。若 Windows 在启动时拦截程序，检查 Code Integrity 事件 3077，保留系统安全设置。

## 选择改动并打包

- 安卓安装包由 Google Drive 私有归档，见 [Android 说明](../../../android/README.md)。ECS 发布清单排除 APK、安卓备用 ZIP、安装页和 `public/downloads/android/`。回滚或整站恢复时也不要重新开放已撤下的下载链接。
- 列出本次修改和运行依赖，运行相关测试及 `npm test`。按显式相对路径清单打包，排除凭据、用户数据、开发工具和无关变更。微信网页与 Web 的同名脚本需要分别核对。
- 通过 Workbench 在服务器读取目标文件的原始字节 SHA-256，和此次改动所基于的版本比较。记录旧、新哈希和新增文件应不存在的条件。若线上有额外变化，先合并差异。若目标均为新版，直接验收。
- 文本原始哈希不同，可仅将 CRLF 转成 LF 做第二次比较。仅换行不同的文件跳过，清单仍记录线上原始哈希。二进制文件只比原始字节。中文路径缺失时检查历史解压乱码，必要时以 `name.encode("cp866").decode("utf-8")` 辅助定位，核实内容哈希后按新增路径补齐，保留旧路径和无关下载文件。
- 核对 `systemctl show -p MainPID --value solar-monitor` 对应的 `/proc/<PID>/cwd` 和 `/proc/<PID>/exe`。前者须与受管目录内的 current 真实路径一致，后者用于检查 Node 版本和执行 `--check`。非交互 shell 的 PATH 可能没有 node。兼容服务器上的 Python 3.6，禁止照搬开发机的绝对路径。
- 在被 Git 忽略的 .deploy 子目录生成本次发布包、清单和脚本。可参考原电脑 .deploy 下的 publish.sh，逐项核实路径和回滚动作。不要复用历史包中的固定清单。云端用 `wb.stage()` 将包暂存到 `/opt/solar-monitor/staging/<包名去掉.tar.gz>/`。手动 CLI 用 `workbench upload <本地包> <远程包> <目标参数>`。每次使用唯一版本路径。

## 发布、验证和回滚

1. 使用 `workbench exec <目标参数> --timeout 120 -c <远端命令>`。避免本地 shell 展开远端变量。先确认包哈希及归档成员与清单一致，拒绝绝对路径、路径穿越、链接和特殊文件，再解到独立暂存目录。检查 /opt/solar-monitor/.solar-monitor-managed、current 的真实路径和清单中各文件的基线，拒绝路径越界及意外覆盖。
2. 替换前将原文件和权限备份至 /opt/solar-monitor/backups/，记录本次新增路径。在目标文件所在文件系统暂存并逐文件原子替换，保留服务账户读取权限。数据迁移须单独明确范围并备份。
3. Node 直接提供的静态文件通常无需重启。后端改动通过语法检查后重启 solar-monitor。先查服务器本机 HTTP，再从公网验证 /api/health、受影响入口及功能。比对静态响应与发布包的哈希。public/index.html 对应 /app/，public/simulator.html 对应 /manage/，微信页为 /wechat/index.html。
4. 验收失败则恢复本次备份，撤销本次新增且未被其他发布修改的文件。若还原后端须重新启动并复核。若中途失联，先查远端哈希、备份及服务状态再决定后续动作。再次校验备份和线上清单，确认原数据文件仍可用，报告实际提交、验证范围、线上入口和备份位置。健康接口的 configured 只代表已配置，不能据此声称已验证模型问答。
