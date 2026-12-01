const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, 'raw');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: 'new',
    userDataDir: path.join(__dirname, 'mp-profile'),
    args: ['--no-sandbox', '--window-size=1440,900'],
    defaultViewport: { width: 1440, height: 900 },
  });
  const page = await browser.newPage();
  await page.goto('https://mp.weixin.qq.com/', { waitUntil: 'networkidle2', timeout: 60000 });
  await new Promise(r => setTimeout(r, 2500));
  await page.screenshot({ path: path.join(OUT, 'mp-login-page.png') });
  fs.writeFileSync(path.join(OUT, 'mp-login-url.txt'), page.url());
  console.log('login page:', page.url());

  // 等待扫码登录成功（URL 带 token 且不再是登录页）
  const deadline = Date.now() + 300000;
  let loggedIn = false;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 3000));
    const url = page.url();
    if (/token=\d+/.test(url) && !/login|scanqrcode/.test(url)) { loggedIn = true; break; }
  }
  console.log('loggedIn:', loggedIn, page.url());
  if (loggedIn) {
    await new Promise(r => setTimeout(r, 3000));
    const token = (page.url().match(/token=(\d+)/) || [])[1];
    await page.goto(`https://mp.weixin.qq.com/wxamp/wacodepage/getcodepage?token=${token}&lang=zh_CN`, { waitUntil: 'networkidle2', timeout: 60000 });
    await new Promise(r => setTimeout(r, 3000));
    await page.screenshot({ path: path.join(OUT, 'mp-version-page.png'), fullPage: true });
    fs.writeFileSync(path.join(OUT, 'mp-version-text.txt'), await page.evaluate(() => document.body.innerText));
    console.log('version page saved');
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
