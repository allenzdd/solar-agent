// 模拟器验证：连接已开启自动化端口的 IDE，采集控制台错误、基础库版本、web-view 状态并截图
// 用法: 先 cli auto --project <项目> --auto-port 9421，再 node sim-test.js [截图名]
const automator = require('miniprogram-automator');
const path = require('path');
const fs = require('fs');

const RAW = path.join(__dirname, 'raw');
fs.mkdirSync(RAW, { recursive: true });
const shotName = process.argv[2] || 'sim-test.png';

(async () => {
  const mini = await automator.connect({ wsEndpoint: 'ws://localhost:9421' });
  const logs = [];
  mini.on('console', msg => {
    try { logs.push({ type: msg.type, args: (msg.args || []).map(a => typeof a === 'string' ? a : JSON.stringify(a)) }); } catch (e) {}
  });
  const info = await mini.systemInfo();
  console.log('SDKVersion:', info.SDKVersion, '| platform:', info.platform, '| version:', info.version);
  await new Promise(r => setTimeout(r, 12000));
  const page = await mini.currentPage();
  console.log('page:', page && page.path);
  try {
    const wv = await page.$('web-view');
    console.log('web-view element:', !!wv);
    if (wv) console.log('web-view src:', await wv.attribute('src'));
  } catch (e) { console.log('web-view query error:', e.message); }
  await mini.screenshot({ path: path.join(RAW, shotName) });
  console.log('--- console (' + logs.length + ') ---');
  logs.forEach(l => console.log('[' + l.type + ']', l.args.join(' ').slice(0, 400)));
  await mini.close();
  console.log('DONE');
})().catch(e => { console.error('FATAL:', e.message); process.exit(1); });