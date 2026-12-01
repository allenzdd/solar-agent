const automator = require('miniprogram-automator');
const fs = require('fs');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://localhost:9420' });
  const out = {};
  await sleep(2500);
  await mp.reLaunch('/pages/chat/chat');
  await sleep(4000);
  const page = await mp.currentPage();
  const d0 = await page.data();
  out.welcome = { cards: (d0.cards || []).length, firstCard: d0.cards && d0.cards[0], welcomeMode: d0.welcomeMode };

  // 换一批 + 推荐技能
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.refreshSugs(); });
  await sleep(600);
  const d1 = await page.data();
  out.afterRefresh = { sugIdx: d1.sugIdx, firstTitle: d1.cards[0] && d1.cards[0].title };
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.switchWelcome({ currentTarget: { dataset: { m: 'skills' } } }); });
  await sleep(600);
  const d2 = await page.data();
  out.skills = (d2.cards || []).map(c => c.title);

  // 对话抽屉
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.openHistory(); });
  await sleep(500);
  out.historyOn = (await page.data()).historyOn;
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.newChat(); });
  await sleep(500);
  out.afterNewChat = { historyOn: (await page.data()).historyOn, messages: (await page.data()).messages.length };

  // 发起对话，验证 markdown + SSE
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.ask('今天各电站发电量和收益怎么样？'); });
  const t0 = Date.now();
  let streamingSeen = false;
  while (Date.now() - t0 < 90000) {
    await sleep(1500);
    const d = await page.data();
    const msgs = d.messages || [];
    const last = msgs[msgs.length - 1];
    if (last && last.streaming && last.html && last.html.includes('<strong')) streamingSeen = true;
    if (!d.generating && msgs.length >= 2) {
      out.chatError = !!last.error;
      out.chatSource = last.source || '';
      out.htmlSample = (last.html || '').slice(0, 500);
      out.htmlHasList = (last.html || '').includes('<li style');
      out.htmlHasStrong = (last.html || '').includes('<strong style');
      out.historySaved = (await mp.evaluate(() => (wx.getStorageSync('xy_native_history') || []).length));
      break;
    }
  }
  out.streamingMarkdownSeen = streamingSeen;

  fs.writeFileSync('test-result-4.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await mp.disconnect();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
