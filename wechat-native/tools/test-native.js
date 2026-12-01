const automator = require('miniprogram-automator');
const fs = require('fs');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const brief = (o, n = 700) => {
  const s = JSON.stringify(o);
  return s.length > n ? s.slice(0, n) + '…' : s;
};

(async () => {
  fs.mkdirSync('shots', { recursive: true });
  const mp = await automator.connect({ wsEndpoint: 'ws://localhost:9420' });
  const out = {};
  await sleep(2000);

  const shot = async (page, name) => {
    try { await page.screenshot({ path: `shots/${name}.png` }); out['shot_' + name] = 'ok'; }
    catch (e) { out['shot_' + name] = 'unsupported'; }
  };
  const dump = async name => {
    const page = await mp.currentPage();
    out[name] = brief(await page.data());
    await shot(page, name);
    return page;
  };

  await mp.switchTab('/pages/home/home');
  await sleep(4000);
  const home = await dump('home');

  await mp.switchTab('/pages/ops/ops');
  await sleep(3500);
  await dump('ops');

  await mp.switchTab('/pages/dev/dev');
  await sleep(3500);
  await dump('dev');

  await mp.switchTab('/pages/svc/svc');
  await sleep(2000);
  await dump('svc');

  await mp.switchTab('/pages/me/me');
  await sleep(2000);
  await dump('me');

  await mp.switchTab('/pages/home/home');
  await sleep(2500);
  try {
    const page = await mp.currentPage();
    await page.callMethod('switchHome', { currentTarget: { dataset: { m: 'stat' } } });
    await sleep(5000);
    await dump('stat');
  } catch (e) { out.stat = 'err: ' + e.message; }

  await mp.reLaunch('/pages/chat/chat');
  await sleep(3500);
  try {
    const page = await mp.currentPage();
    await page.callMethod('ask', '苏州仿真电站现在功率和 SOC 是多少？');
    const t0 = Date.now();
    let streamingSeen = false;
    let finalText = '';
    while (Date.now() - t0 < 90000) {
      await sleep(1500);
      const d = await page.data();
      const msgs = d.messages || [];
      const last = msgs[msgs.length - 1];
      if (last && last.streaming && last.text && last.text.length > 10) streamingSeen = true;
      if (!d.generating && msgs.length >= 2) {
        finalText = last.text || '';
        out.chatNote = d.note;
        out.chatSource = last.source || '';
        out.chatError = !!last.error;
        break;
      }
    }
    out.chatStreamingSeen = streamingSeen;
    out.chatText = finalText.slice(0, 300);
    await shot(page, 'chat');
  } catch (e) { out.chat = 'err: ' + e.message; }

  fs.writeFileSync('test-result.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await mp.disconnect();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
