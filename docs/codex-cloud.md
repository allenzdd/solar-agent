# 光伏 Agent 跨端开发交接

各端在 Codex Cloud 选择已保存的 `solar-agent` 环境，默认仓库为 `allenzdd/solar-agent`，分支为 `main`。换设备继续同一项工作时，优先打开原云端任务。未提交文件、聊天记录、浏览器存储和本机凭据不会随 Git 同步。

新任务可能使用独立检出目录。跨任务交接前，将要交接的代码提交并推送到约定分支，记录分支名和提交号。接续时用 `git status -sb` 和 `git log -1 --oneline` 核对。若改动尚未合并到 main，在干净工作区用 `git fetch origin <分支名>` 和 `git log -1 --oneline FETCH_HEAD` 核对交接版本，再用 `git switch -c <新分支名> FETCH_HEAD` 开始开发。

## 开发与验证

使用 Node.js 20.12 或更高版本，执行 `npm test` 检查构建及测试。使用 `HOST=127.0.0.1 npm start` 启动隔离开发实例。默认端口 8788，检查 /api/health、/app/、/manage/ 和 /wechat/index.html。首次运行可生成开发口令，不能用它们替换生产口令。不要将开发实例指向生产数据目录。

| 功能 | 主要执行位置 |
| --- | --- |
| 电站、设备、功率、收益、告警和历史图表 | Web 与微信页面展示，服务端提供快照及查询 |
| 电站配置、光储实时仿真、运行权、控制指令 | 管理页推进仿真，后端保存状态和指令 |
| 历史补算、SOC、报表、健康分析、风险及遮挡演练 | Node.js 后端，详见 data-storage.md |
| 小源、多轮工具查询、图片、积分 | 后端编排及计费逻辑，外部模型推理 |
| 策略、设计、家庭技能、Shelly 接入、提醒及售后 | 页面和接口协作，部分偏好与演示数据只在设备本地 |
| 安卓、微信原生及 web-view | 各自构建发布，安卓离线语音在设备运行 |

## 沿用现有生产配置

### 模型与发布交接

1. 在 Codex 的「设置 → Codex Cloud → Personal vault」中添加模型的网络密钥。原电脑若已有对应环境变量，可用「Import local variables」一次性导入选中的变量。只在 .env 文件中保存的值可在原电脑上直接填入密钥设置。不要把值贴到聊天里。
2. 在 solar-agent 环境的 HTTP secrets 中将个人密钥绑定为 `DEEPSEEK_API_KEY`，允许的域名填写实际模型主机名，默认 `api.deepseek.com`。使用独立视觉服务时单独绑定 `VISION_API_KEY` 和对应域名。保存设置并在新任务中验证。开发实例的 /api/health 返回 configured 为 true 只表明读到了配置，需用开发数据完成一次问答才能证明凭据有效。
3. 仓库已带有[发布技能](../.agents/skills/solar-ecs-deploy/SKILL.md)。原电脑通过阿里云 Workbench 发布。在可信发布环境中安装兼容的 CLI 并通过阿里云授权，设置 `SOLAR_ECS_INSTANCE_ID`，在仓库根目录运行 `node .agents/skills/solar-ecs-deploy/scripts/check-target.mjs`。检查使用原项目默认的本机端口 8788，实际端口不同需先核对。检查通过后再比对本次文件基线。不要将登录会话、个人凭据或生产口令分发给普通开发任务。
4. 跨端同步时，模型凭据和部署授权各自验证。开发实例生成的控制口令只用于开发。线上 ECS 继续使用原有配置。

### 核对清单

- 线上入口为 https://fssolarhw.online 。保留 ECS 的 .env、DATA_DIR、workspace.json、history.json、反向代理和证书。发布前先核实实际路径、备份与回滚方式。
- 核对 DEEPSEEK_API_KEY、DEEPSEEK_MODEL、DEEPSEEK_BASE_URL、可选 VISION_API_KEY、VISION_BASE_URL、VISION_MODEL，以及 MANAGER_TOKEN 和 APP_CONTROL_TOKEN。视觉密钥缺省时回退至模型密钥。其余限流和超时项见 .env.example。仅检查配置状态，不记录值。
- 微信核对 AppID、业务域名和上传权限。安卓更新须沿用原签名及别名，Windows 用户加密的密码文件需在原账户下处理，详见 ../android/README.md。不要重新生成生产签名。
- 不将私钥、签名文件、密码或生产数据提交至 Git。实际发布后核对健康接口、各端入口、数据连续性和版本。

## Linux 云端任务操作

在仓库根目录执行。新的云端任务应先检查分支和工作区，保留尚未提交的修改。下面的检查不会发布应用。

### 开发实例与模型

```sh
npm test
node scripts/cloud-check.mjs
node scripts/cloud-check.mjs --model
```

检查脚本使用回环地址、随机端口、临时数据和随机开发口令，退出后清理临时数据。最后一条会通过开发实例发起一次最多 32 个输出 token 的真实连接测试，可能产生模型费用。只有收到预期回复才算通过。线上健康接口的 configured 字段不能验证云端开发密钥。

### Android 原签名构建

在 Linux x86-64 使用 Python 3.11+、curl、unzip、含 jdk.compiler 模块的 Java 21。指定 ANDROID_SDK_ROOT 或 ANDROID_HOME 时需已有 Platform 36 和 Build Tools 36.0.0。否则脚本从 Google 下载并校验固定版本，语音资源使用 Windows 工程的校验清单。依赖缓存和输出分别位于 android/dependencies、android/build。

```sh
python3 android/build-cloud.py --unsigned
python3 android/build-cloud.py --keystore "$SOLAR_ANDROID_KEYSTORE"
```

选择一种模式即可。签名时从 Google Drive 的 Codex/SolarAgent/Android-Signing/solar-agent.p12 读取原文件，在仓库外的私有临时目录中以 0600 权限保存，将 SOLAR_ANDROID_KEYSTORE 指向它，结束后无论成功失败都移除临时副本。密码由环境变量 SOLAR_ANDROID_SIGNING_PASSWORD 提供。只使用 solar-agent 别名，无自动生成密钥逻辑。签名和对齐检查通过后输出 android/build/solar-agent.apk。正式升级前单独核对已装版本的签名和 versionCode，递增版本并做真机覆盖测试。

已验签的正式安装包按 [Android 归档说明](../android/README.md) 存放在私人 Google Drive 的 `Codex/SolarAgent/03-发布归档/Android/`。后续由 Codex 按版本取回，不再部署到 ECS。

### 微信 web-view

正式工程为 wechat-webview。保留基础库 2.33.0、静态 web-view 和 blank 组件。依赖单独安装，运行第三方工具时排除无关的云端凭据。

```sh
d=$(mktemp -d)
env -i PATH="$PATH" HOME="$d" HTTPS_PROXY="$HTTPS_PROXY" NODE_EXTRA_CA_CERTS="$NODE_EXTRA_CA_CERTS" npm ci --prefix wechat-webview/tools/cloud --ignore-scripts --no-audit --no-fund
env -i PATH="$PATH" HOME="$d" HTTPS_PROXY="$HTTPS_PROXY" NODE_EXTRA_CA_CERTS="$NODE_EXTRA_CA_CERTS" node wechat-webview/tools/cloud/build.cjs check
```

check 使用默认项目属性做本地编译，生成 tools/out/local-check.zip。微信文件扩展名接口不可用时 SDK 使用内置列表。该结果不证明账号权限、域名或真机兼容性。临时 HOME 包含 npm 和编译缓存，任务结束后可清理。

仅在获准远程操作时使用 preview 或 upload，后面附明确的三段版本号。需传入 SOLAR_WECHAT_KEY_PATH 指向仓库外的微信代码上传密钥，并核对 CI 出口 IP 白名单、微信服务连通性及主体资格。preview 生成 tools/out/preview.png，upload 上传开发版。两者都不提交审核或正式发布。不得复用原电脑的登录缓存。

### ECS 只读核对与发布

```sh
python3 -B .agents/skills/solar-ecs-deploy/scripts/cloud-check.py
```

仅在可信环境绑定 ALIBABA_CLOUD_ACCESS_KEY_ID 和 ALIBABA_CLOUD_ACCESS_KEY_SECRET。脚本校验固定版本的官方 Workbench，使用临时 CredentialsCmd 配置。若未设置 SOLAR_ECS_INSTANCE_ID，则只在北京区列表中查找已确认实例的指纹，找不到时停止。更换实例需重新核对。该检查不验证上传权限。发布前仍须按仓库技能逐文件比对、备份和准备回滚。Workbench 非交互 shell 未必有 node，发布涉及后端时应核实服务实际使用的运行时。

实际发布请直接按[发布技能](../.agents/skills/solar-ecs-deploy/SKILL.md)使用 `cloud_workbench.workbench()`，在同一会话中完成预检、传输和验收。仅在排查连通性时单独运行上述只读命令。会话上限、OSS 连接拒绝、分段续传及退出清理均见技能中的故障处理表。

首次只读核对发现的差异已经过后续发布处理。以 `c2ae6d3` 发布时更新了 6 个运行文件、补齐 2 个中文路径，保留历史乱码文件和独立下载资源。独立构建脚本未作为 Node 运行依赖上传。下次仍须重新核对线上原始字节和当前进程，不能复用历史差异清单。
