const puppeteer = require('puppeteer-core');
const path = require('path');
const OUT = path.join(__dirname, 'raw');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: 'new',
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage();
  await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.40');
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('requestfailed', r => errors.push('reqfail: ' + r.url() + ' ' + (r.failure() || {}).errorText));
  await page.goto('https://fssolarhw.online/wechat/index.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(8000);
  await page.screenshot({ path: path.join(OUT, 'h5-mobile.png') });
  const info = await page.evaluate(() => ({
    title: document.title,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    bodyText: document.body.innerText.slice(0, 600),
    htmlHeight: document.documentElement.scrollHeight,
  }));
  console.log(JSON.stringify(info, null, 2));
  console.log('ERRORS:\n' + errors.slice(0, 20).join('\n'));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
