const automator = require('miniprogram-automator');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://localhost:9420' });
  await sleep(1500);
  await mp.switchTab('/pages/ops/ops');
  await sleep(3000);
  const out = await mp.evaluate(() => {
    const ps = getCurrentPages();
    const p = ps[ps.length - 1];
    return { donutReady: !!p._donutCtx, size: p._donutSize || 0 };
  });
  console.log(JSON.stringify(out));
  await mp.disconnect();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
