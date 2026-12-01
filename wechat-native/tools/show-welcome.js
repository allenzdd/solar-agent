const automator = require('miniprogram-automator');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://localhost:9420' });
  await sleep(1200);
  await mp.reLaunch('/pages/chat/chat');
  await sleep(4000);
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.newChat(); p.switchWelcome({ currentTarget: { dataset: { m: 'questions' } } }); });
  await sleep(1500);
  console.log('welcome shown');
  await mp.disconnect();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
