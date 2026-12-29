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
