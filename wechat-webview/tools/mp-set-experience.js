// 将指定开发版设为体验版并导出体验版二维码
// 用法: node mp-set-experience.js <版本号>
// 依赖: 系统 Chrome + 已登录 mp.weixin.qq.com 的浏览器会话目录（默认复用 wechat-native/tools/mp-profile）
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const VERSION = process.argv[2];
if (!VERSION) { console.error('usage: node mp-set-experience.js <version>'); process.exit(1); }

const RAW = path.join(__dirname, 'raw');
fs.mkdirSync(RAW, { recursive: true });
const PROFILE = process.env.MP_PROFILE || path.resolve(__dirname, '..', '..', 'wechat-native', 'tools', 'mp-profile');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: 'new',
    userDataDir: PROFILE,
    args: ['--no-sandbox', '--window-size=1440,900'],
    defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 2 },
  });
  const page = await browser.newPage();

  // 1. 登录态检查 + token
  await page.goto('https://mp.weixin.qq.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(4000);
  const token = (page.url().match(/token=(\d+)/) || [])[1];
  if (!token) {
    await page.screenshot({ path: path.join(RAW, 'mp-login-page.png') });
    console.log('NOT_LOGGED_IN');
    await browser.close();
    process.exit(2);
  }

  // 2. 版本管理页
  await page.goto(`https://mp.weixin.qq.com/wxamp/wacodepage/getcodepage?token=${token}&lang=zh_CN`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  let pageText = '';
  for (let i = 0; i < 30; i++) {
    await sleep(1500);
    pageText = await page.evaluate(() => document.body.innerText);
    if (pageText.includes('开发版本') && pageText.includes(VERSION)) break;
  }
  if (!pageText.includes(VERSION)) {
    await page.screenshot({ path: path.join(RAW, 'mp-version-page.png'), fullPage: true });
    console.log('VERSION_NOT_FOUND: ' + VERSION);
    await browser.close();
    process.exit(3);
  }
  await page.screenshot({ path: path.join(RAW, 'mp-version-before.png'), fullPage: true });

  // 3. 点击目标版本对应的「体验版」操作
  const clicked = await page.evaluate((ver) => {
    const leaves = Array.from(document.querySelectorAll('a, button, span, div'))
      .filter(el => el.children.length === 0 && (el.textContent || '').trim() === '体验版' && el.getBoundingClientRect().width > 0);
    if (!leaves.length) return { ok: false, reason: 'no 体验版 element' };
    let target = null;
    for (const el of leaves) {
      let p = el;
      for (let i = 0; i < 8 && p; i++) {
        const t = p.innerText || '';
        if (t.includes(ver) && t.includes('版本号')) { target = el; break; }
        p = p.parentElement;
      }
      if (target) break;
    }
    target = target || leaves[leaves.length - 1];
    target.click();
    return { ok: true, matchedVersion: !!target };
  }, VERSION);
  console.log('click:', JSON.stringify(clicked));
  if (!clicked.ok) { await browser.close(); process.exit(4); }
  await sleep(3000);

  // 4. 如有确认弹窗则确认
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button, a'))
      .filter(el => /^(确定|确认|设为体验版)$/.test((el.textContent || '').trim()) && el.getBoundingClientRect().width > 0);
    if (btns.length) btns[btns.length - 1].click();
  });

  // 5. 等待体验版二维码弹窗
  let qrReady = false;
  for (let i = 0; i < 20; i++) {
    await sleep(1500);
    const t = await page.evaluate(() => document.body.innerText);
    if (t.includes('扫码访问体验版') && t.includes('该二维码')) { qrReady = true; break; }
  }
  await page.screenshot({ path: path.join(RAW, 'mp-experience-dialog.png'), fullPage: true });
  if (!qrReady) {
    console.log('QR_DIALOG_NOT_FOUND');
    await browser.close();
    process.exit(5);
  }

  // 6. 导出二维码图片（弹窗中最大的可见 img）
  const qrHandle = await page.evaluateHandle(() => {
    const imgs = Array.from(document.querySelectorAll('img'))
      .filter(img => { const r = img.getBoundingClientRect(); return r.width >= 100 && r.height >= 100 && r.top >= 0; });
    imgs.sort((a, b) => (b.getBoundingClientRect().width * b.getBoundingClientRect().height) - (a.getBoundingClientRect().width * a.getBoundingClientRect().height));
    return imgs[0] || null;
  });
  const qrEl = qrHandle.asElement();
  const qrFile = path.join(RAW, `experience-qrcode-${VERSION}.png`);
  if (qrEl) {
    await qrEl.screenshot({ path: qrFile });
    console.log('QR_SAVED: ' + qrFile);
  } else {
    console.log('QR_IMG_NOT_FOUND (see mp-experience-dialog.png)');
  }

  const finalText = await page.evaluate(() => document.body.innerText);
  const validity = (finalText.match(/该二维码[^\n]*/) || [''])[0];
  const versionLine = (finalText.match(/体验版[\s\S]{0,200}?路径[^\n]*/) || [''])[0];
  fs.writeFileSync(path.join(RAW, 'mp-experience-text.txt'), finalText);
  console.log('VALIDITY: ' + validity);
  console.log('DONE');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });