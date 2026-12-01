const puppeteer = require('puppeteer-core');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ICONS = {
  back: ['#f4f7ff', '<path d="m14.5 5-7 7 7 7"/>'],
  chats: ['#b1bfd6', '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M14 5v14m3-10h1m-1 4h1"/>'],
  plus: ['#b1bfd6', '<path d="M12 5v14M5 12h14"/>'],
  mic: ['#b1bfd6', '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6"/>'],
  send: ['#ffffff', '<path d="M12 19V5M6 11l6-6 6 6"/>']
};

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 700, height: 200, deviceScaleFactor: 2 });
  const body = Object.entries(ICONS).map(([n, [c, inner]]) =>
    `<div id="t-${n}" style="width:48px;height:48px;display:inline-block"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg></div>`).join('');
  await page.setContent(`<html><body style="margin:0;background:transparent">${body}</body></html>`);
  for (const n of Object.keys(ICONS)) {
    const el = await page.$('#t-' + n);
    await el.screenshot({ path: `../miniprogram/images/xy-t-${n}.png`, omitBackground: true });
  }
  console.log('tool icons saved');
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
