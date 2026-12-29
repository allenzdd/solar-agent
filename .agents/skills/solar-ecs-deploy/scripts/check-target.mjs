// Read-only Workbench check. Never print CLI output, credentials or the target ID.
import { spawnSync } from 'node:child_process';
import { isAbsolute } from 'node:path';

function fail(message) {
  console.error(message);
  process.exit(1);
}

const instance = process.env.SOLAR_ECS_INSTANCE_ID;
if (!/^i-[a-z0-9]+$/.test(instance ?? '')) fail('请在可信发布环境设置已核对的 SOLAR_ECS_INSTANCE_ID。');
const override = process.env.SOLAR_WORKBENCH_BIN;
if (override && !isAbsolute(override)) fail('SOLAR_WORKBENCH_BIN 需要绝对路径。');
const cli = override || (process.platform === 'win32' ? 'workbench.exe' : 'workbench');

function run(args, error) {
  const result = spawnSync(cli, args, { timeout: 60000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.status !== 0 && /Forbidden\.ResourceSessionLimit\b/.test(result.stderr + result.stdout)) {
    console.error('Workbench 活动会话已达上限。等待释放后复用同一配置重试，勿关闭他人会话。');
    process.exit(75);
  }
  if (result.error || result.status !== 0) fail(error);
  return result.stdout;
}

run(['version'], 'Workbench CLI 不可用，请核对安装位置和运行权限。');
const command = [
  'set -eu',
  'cd /opt/solar-monitor',
  'test -f .solar-monitor-managed',
  'test -d "$(readlink -f current)"',
  'systemctl is-active --quiet solar-monitor',
  // Non-interactive Workbench shells may not inherit the service's Node PATH.
  'health=$(curl -fsS --max-time 5 http://127.0.0.1:8788/api/health)',
  'if command -v python3 >/dev/null 2>&1; then',
  `  printf %s "$health" | python3 -c 'import sys,json;sys.exit(json.load(sys.stdin).get("service")!="solar-monitor")'`,
  'else',
  `  printf %s "$health" | node -e 'if (JSON.parse(require("fs").readFileSync(0,"utf8")).service !== "solar-monitor") process.exit(1)'`,
  'fi',
  'echo solar-monitor-ready'
].join('\n');
const output = run(['exec', '-i', instance, '-r', 'cn-beijing', '--timeout', '20', '-c', command],
  '只读检查未通过，请核对 Workbench 授权、实例、托管标记、服务和本机端口 8788。');
if (!output.split(/\r?\n/).some(line => line.trim() === 'solar-monitor-ready')) fail('未收到服务就绪标记。');
console.log('已通过 Workbench 只读检查。发布前仍须比对线上文件基线。');
