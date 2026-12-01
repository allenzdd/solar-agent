const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, 'raw');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const token = fs.readFileSync(path.join(OUT, 'mp-token.txt'), 'utf8').trim();
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: 'new',
    userDataDir: path.join(__dirname, 'mp-profile'),
    args: ['--no-sandbox', '--window-size=1440,900'],
    defaultViewport: { width: 1440, height: 900 },
  });
  const page = await browser.newPage();
  await page.goto(`https://mp.weixin.qq.com/wxamp/wacodepage/getcodepage?token=${token}&lang=zh_CN`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  // 等到页面出现"开发版本"且版本号已渲染
  for (let i = 0; i < 30; i++) {
    await sleep(1500);
    const t = await page.evaluate(() => document.body.innerText);
    if (/开发版本[\s\S]*\d+\.\d+\.\d+/.test(t) && !/体验版/.test(t.split('开发版本')[0])) { await sleep(1500); break; }
  }
  const text = await page.evaluate(() => document.body.innerText);
  console.log(text.split('\n').filter(l => /版本号|^\d+\.\d+\.\d+$|体验版|提交时间|项目备注/.test(l)).join('\n'));
  await page.screenshot({ path: path.join(OUT, 'mp-version-after-upload.png'), fullPage: true });

  const clicked = await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll('a, button, span'));
    const cands = all.filter(el => el.children.length === 0 && /^体验版$/.test((el.textContent || '').trim()) && el.getBoundingClientRect().width > 0);
    if (!cands.length) return { ok: false, reason: 'no 体验版 element' };
    const el = cands[cands.length - 1];
    el.click();
    return { ok: true, tag: el.tagName, text: el.textContent };
  });
  console.log('click 体验版:', JSON.stringify(clicked));
  await sleep(5000);
  await page.screenshot({ path: path.join(OUT, 'mp-after-click.png'), fullPage: true });
  const after = await page.evaluate(() => document.body.innerText);
  fs.writeFileSync(path.join(OUT, 'mp-after-click-text.txt'), after);
  console.log('--- after ---');
  console.log(after.split('\n').filter(l => /版本号|^\d+\.\d+\.\d+$|体验版|路径|有效|pages\//.test(l)).join('\n'));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
