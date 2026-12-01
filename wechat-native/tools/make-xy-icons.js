const puppeteer = require('puppeteer-core');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const NAMES = ['overview', 'solar', 'revenue', 'alarm', 'power', 'chart', 'battery', 'report', 'design', 'health'];

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 900, height: 400, deviceScaleFactor: 2 });
  await page.goto('file:///C:/Users/z00492671/Documents/ChatGPT/%E5%85%89%E4%BC%8FAgent/wechat-native/tools/xy-icons.html');
  await page.waitForSelector('#ic-health svg');
  for (const n of NAMES) {
    const el = await page.$('#ic-' + n);
    await el.screenshot({ path: `../miniprogram/images/xy-ic-${n}.png`, omitBackground: true });
  }
  console.log('10 icons saved');
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
