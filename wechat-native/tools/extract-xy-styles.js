const puppeteer = require('puppeteer-core');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fs = require('fs');

const PROPS = ['background', 'background-image', 'background-color', 'color', 'font-size', 'font-weight', 'line-height', 'padding', 'margin', 'border-radius', 'border', 'width', 'height', 'max-width', 'gap', 'display', 'align-items', 'justify-content', 'box-shadow', 'letter-spacing', 'flex'];

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.goto('https://fssolarhw.online/wechat/index.html', { waitUntil: 'networkidle2', timeout: 60000 });
  await new Promise(r => setTimeout(r, 3000));
  await page.evaluate(() => { if (typeof openXY === 'function') openXY(); });
  await new Promise(r => setTimeout(r, 1200));

  const sels = ['.xy-top', '.xy-top .ti', '#xy-history-open', '.xy-intro', '.xy-hero', '.xy-hero .orb', '.xy-hero .hi', '.xy-hero .sub', '.xy-welcome', '.xy-welcome-switch', '#xy-questions-tab', '#xy-skills-tab', '#xy-refresh', '.xy-sugs', '.xy-sug', '.xy-sug-copy', '.xy-sug-copy strong', '.xy-sug-copy span', '.xy-sug-icon', '.xy-sug-icon[data-tone="amber"]', '.xy-sug-icon[data-tone="mint"]', '.xy-sug-icon[data-tone="violet"]', '.xy-bottom', '.xy-input-wrap', '.xy-input-row', '#xy-input', '#xy-send', '.xy-chat'];
  const styles = await page.evaluate((sels, PROPS) => {
    const out = {};
    for (const s of sels) {
      const el = document.querySelector(s);
      if (!el) { out[s] = null; continue; }
      const cs = getComputedStyle(el);
      const o = {};
      PROPS.forEach(p => { o[p] = cs.getPropertyValue(p); });
      out[s] = o;
    }
    return out;
  }, sels, PROPS);

  // 注入示例消息看气泡样式
  const bubbles = await page.evaluate((PROPS) => {
    const chat = document.getElementById('xy-chat');
    const u = document.createElement('div'); u.className = 'msg user';
    u.innerHTML = '<div class="bubble">苏州现在功率多少？</div>';
    const a = document.createElement('div'); a.className = 'msg ai';
    a.innerHTML = '<div class="bubble"><p><strong>苏州仿真电站当前 12 kW。</strong></p><ul><li>SOC 10%</li><li>温度 36℃</li></ul></div>';
    chat.append(u, a);
    const grab = el => {
      if (!el) return null;
      const cs = getComputedStyle(el); const o = {};
      PROPS.forEach(p => { o[p] = cs.getPropertyValue(p); });
      return o;
    };
    return {
      msgUser: grab(u), msgAi: grab(a),
      bubbleUser: grab(u.querySelector('.bubble')),
      bubbleAi: grab(a.querySelector('.bubble'))
    };
  }, PROPS);

  await new Promise(r => setTimeout(r, 500));
  await page.evaluate(() => { document.getElementById('xy-intro').style.display = 'none'; });
  await new Promise(r => setTimeout(r, 300));
  await page.screenshot({ path: 'raw/h5-xy-bubbles.png' });

  fs.writeFileSync('raw/h5-xy-styles.json', JSON.stringify({ styles, bubbles }, null, 2));
  console.log(JSON.stringify({ styles, bubbles }, null, 2));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
