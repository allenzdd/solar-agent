const automator = require('miniprogram-automator');
const fs = require('fs');
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function freshPage(mp) {
  const p = await mp.currentPage();
  await p.data().catch(() => {});
  return p;
}

(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://localhost:9420' });
  const out = {};
  await sleep(1500);

  await mp.switchTab('/pages/home/home');
  await sleep(3500);
  let page = await freshPage(mp);
  let ok = false;
  for (let i = 0; i < 3 && !ok; i++) {
    try {
      await page.callMethod('switchHome', { currentTarget: { dataset: { m: 'stat' } } });
      ok = true;
    } catch (e) {
      out['statRetry' + i] = e.message;
      await sleep(2000);
      page = await freshPage(mp);
    }
  }
  await sleep(6000);
  const sd = await page.data();
  out.stat = {
    mode: sd.mode,
    statMode: sd.statMode,
    kpi: sd.kpi,
    rank: (sd.rank || []).length,
    contrib: sd.contrib,
    statErr: sd.statErr || ''
  };

  await mp.reLaunch('/pages/chat/chat');
  await sleep(4000);
  page = await freshPage(mp);
  ok = false;
  for (let i = 0; i < 3 && !ok; i++) {
    try {
      await page.callMethod('ask', '苏州仿真电站现在功率和 SOC 是多少？');
      ok = true;
    } catch (e) {
      out['chatRetry' + i] = e.message;
      await sleep(2000);
      page = await freshPage(mp);
    }
  }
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
  out.chatText = finalText.slice(0, 400);

  fs.writeFileSync('test-result-2.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await mp.disconnect();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
