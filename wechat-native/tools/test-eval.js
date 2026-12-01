const automator = require('miniprogram-automator');
const fs = require('fs');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://localhost:9420' });
  const out = {};
  await sleep(1500);

  await mp.switchTab('/pages/home/home');
  await sleep(3500);
  await mp.evaluate(() => {
    const ps = getCurrentPages();
    ps[ps.length - 1].switchHome({ currentTarget: { dataset: { m: 'stat' } } });
  });
  await sleep(7000);
  let page = await mp.currentPage();
  const sd = await page.data();
  out.stat = { mode: sd.mode, statMode: sd.statMode, kpi: sd.kpi, rank: (sd.rank || []).length, contrib: sd.contrib, statErr: sd.statErr || '' };

  // 日/周/月/年切换
  for (const m of ['week', 'month', 'year']) {
    await mp.evaluate(mm => {
      const ps = getCurrentPages();
      ps[ps.length - 1].setStatMode({ currentTarget: { dataset: { m: mm } } });
    }, m);
    await sleep(2500);
    const d = await page.data();
    out['stat_' + m] = { statMode: d.statMode, kpi: d.kpi, statLabel: d.statLabel };
  }

  await mp.reLaunch('/pages/chat/chat');
  await sleep(4000);
  await mp.evaluate(q => {
    const ps = getCurrentPages();
    ps[ps.length - 1].ask(q);
  }, '苏州仿真电站现在功率和 SOC 是多少？');

  page = await mp.currentPage();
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

  fs.writeFileSync('test-result-3.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await mp.disconnect();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
