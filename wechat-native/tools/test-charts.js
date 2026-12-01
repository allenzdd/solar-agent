const automator = require('miniprogram-automator');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://localhost:9420' });
  await sleep(1500);
  await mp.switchTab('/pages/home/home');
  await sleep(3500);
  await mp.evaluate(() => {
    const ps = getCurrentPages();
    ps[ps.length - 1].switchHome({ currentTarget: { dataset: { m: 'stat' } } });
  });
  await sleep(7000);
  const out = {};
  out.charts = await mp.evaluate(() => {
    const ps = getCurrentPages();
    const p = ps[ps.length - 1];
    return Object.keys(p._charts || {});
  });
  const page = await mp.currentPage();
  for (const m of ['day', 'month', 'year', 'life']) {
    await mp.evaluate(mm => {
      const ps = getCurrentPages();
      ps[ps.length - 1].setStatMode({ currentTarget: { dataset: { m: mm } } });
    }, m);
    await sleep(2000);
    const d = await page.data();
    out[m] = { statLabel: d.statLabel };
  }
  out.seriesDay = await mp.evaluate(() => {
    const ps = getCurrentPages();
    const p = ps[ps.length - 1];
    const s = p.statSeries();
    return { label: s.label, bars: s.vals.length, sum: Math.round(s.vals.reduce((a, b) => a + b, 0)) };
  });
  console.log(JSON.stringify(out, null, 2));
  await mp.disconnect();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
