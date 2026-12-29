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

### 从原电脑交接

1. 在原电脑定位 `solar-ecs-deploy` 的 SKILL.md 和依赖脚本，检查并移除其中写死的口令、密钥和本机绝对路径。将可共享的技能放入仓库 `.agents/skills/solar-ecs-deploy/`，确认依赖在 Linux 可用。通过代码审查后合入云端任务使用的分支。
2. 在云环境密钥配置中绑定开发所需的模型凭据。需要云端发布时，按原技能约定配置受限的 ECS 部署身份及可信主机指纹。只把发布凭据提供给可信的发布任务。生产服务可继续读取 ECS 上已有的配置。
3. 从新任务验证技能可见、开发实例的 /api/health 返回 configured 为 true，再用开发数据验证一次问答。发布前先只读核对 SSH 主机身份、部署目录和服务状态。首次实际发布后再确认云端发布流程可用。

### 核对清单

- 线上入口为 https://fssolarhw.online 。保留 ECS 的 .env、DATA_DIR、workspace.json、history.json、反向代理和证书。发布前先核实实际路径、备份与回滚方式。
- 核对 DEEPSEEK_API_KEY、DEEPSEEK_MODEL、DEEPSEEK_BASE_URL、可选 VISION_API_KEY、VISION_BASE_URL、VISION_MODEL，以及 MANAGER_TOKEN 和 APP_CONTROL_TOKEN。视觉密钥缺省时回退至模型密钥。其余限流和超时项见 .env.example。仅检查配置状态，不记录值。
- 按 AGENTS.md 沿用 solar-ecs-deploy。需从原电脑核对技能文件、依赖脚本、SSH 主机别名、端口、用户、主机指纹、认证来源、服务名和发布目录。云端须通过安全凭据配置取得授权。缺少技能时不能用 scripts/local-deploy.mjs 代替，它只启动本地服务。
- 微信核对 AppID、业务域名和上传权限。安卓更新须沿用原签名及别名，Windows 用户加密的密码文件需在原账户下处理，详见 ../android/README.md。不要重新生成生产签名。
- 不将私钥、签名文件、密码或生产数据提交至 Git。实际发布后核对健康接口、各端入口、数据连续性和版本。
