const puppeteer = require('puppeteer-core');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fs = require('fs');

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();

  // 1. 透明小源球
  await page.setViewport({ width: 420, height: 420, deviceScaleFactor: 2 });
  await page.goto('file:///C:/Users/z00492671/Documents/ChatGPT/%E5%85%89%E4%BC%8FAgent/wechat-native/tools/ball.html');
  await page.waitForSelector('#ball svg');
  const ball = await page.$('#ball');
  await ball.screenshot({ path: '../miniprogram/images/xy-ball.png', omitBackground: true });
  console.log('xy-ball.png saved');

  // 2. H5 小源首页基准截图
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.goto('https://fssolarhw.online/wechat/index.html', { waitUntil: 'networkidle2', timeout: 60000 });
  await new Promise(r => setTimeout(r, 3500));
  await page.evaluate(() => { if (typeof openXY === 'function') openXY(); });
  await new Promise(r => setTimeout(r, 1500));
  await page.screenshot({ path: 'raw/h5-xy-home.png' });
  // 常用提问区细节
  const intro = await page.$('#xy-intro');
  if (intro) await intro.screenshot({ path: 'raw/h5-xy-intro.png' });
  // 发一条消息看气泡与 markdown 样式（不实际发送，仅看输入区）
  await page.screenshot({ path: 'raw/h5-xy-full.png', fullPage: false });
  console.log('h5 xy shots saved');
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
