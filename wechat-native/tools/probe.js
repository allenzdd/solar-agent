const automator = require('miniprogram-automator');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  console.log('connecting…');
  const mp = await automator.connect({ wsEndpoint: 'ws://localhost:9420' });
  console.log('connected');
  await sleep(3000);
  try {
    const page = await mp.currentPage();
    console.log('page', page.path);
    await sleep(2000);
    console.log('data keys', Object.keys(await page.data()));
  } catch (e) { console.log('currentPage err', e.message); }
  try { console.log('sdk', await mp.evaluate(() => wx.getSystemInfoSync().SDKVersion)); }
  catch (e) { console.log('evaluate err', e.message); }
  await mp.disconnect();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
