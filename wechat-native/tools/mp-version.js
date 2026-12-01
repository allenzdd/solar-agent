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
  await page.goto('https://mp.weixin.qq.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await new Promise(r => setTimeout(r, 4000));
  let url = page.url();
  console.log('home:', url);
  let token = (url.match(/token=(\d+)/) || [])[1];
  if (!token) {
    fs.writeFileSync(path.join(OUT, 'mp-login-url.txt'), url);
    await page.screenshot({ path: path.join(OUT, 'mp-login-page.png') });
    console.log('NOT_LOGGED_IN');
    await browser.close();
    return;
  }
  fs.writeFileSync(path.join(OUT, 'mp-token.txt'), token);
  await page.goto(`https://mp.weixin.qq.com/wxamp/wacodepage/getcodepage?token=${token}&lang=zh_CN`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await new Promise(r => setTimeout(r, 6000));
  console.log('version page:', page.url());
  await page.screenshot({ path: path.join(OUT, 'mp-version-page.png'), fullPage: true });
  fs.writeFileSync(path.join(OUT, 'mp-version-text.txt'), await page.evaluate(() => document.body.innerText));
  await browser.close();
  console.log('saved');
})().catch(e => { console.error(e); process.exit(1); });
