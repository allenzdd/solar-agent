const automator = require('miniprogram-automator');
const fs = require('fs');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://localhost:9420' });
  const out = {};
  await sleep(2000);
  await mp.reLaunch('/pages/chat/chat');
  await sleep(5000);
  const page = await mp.currentPage();

  // 1. 服务端 welcomeQuestions
  const d0 = await page.data();
  out.welcome = { cards: d0.cards.length, thirdGroupCheck: null, plants: d0.plants.length };
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.setData({ sugIdx: 2 }); p.renderCards(); });
  await sleep(400);
  out.welcome.thirdGroupCheck = (await page.data()).cards[0];
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.setData({ sugIdx: 0 }); p.renderCards(); });

  // 2. 更多菜单 + 简易设计表单
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.toggleMore(); });
  out.moreOn = (await page.data()).moreOn;
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.moreAction({ currentTarget: { dataset: { sheet: 'design' } } }); });
  out.designSheet = (await page.data()).sheet;
  await mp.evaluate(() => {
    const p = getCurrentPages().pop();
    p.setData({ 'form.area': '2000', 'form.usage': '1200000', 'form.region': '江苏苏州' });
    p.submitDesign();
  });
  await sleep(1000);
  const d1 = await page.data();
  out.designAsk = { messages: d1.messages.length, firstQ: d1.messages[0] && d1.messages[0].text.slice(0, 60) };

  // 3. chips：猜你想问 / 我的 Skill
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.openGuess(); });
  const d2 = await page.data();
  out.guess = { sheet: d2.sheet, count: d2.guessList.length };
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.openMySkills(); });
  out.skillSheet = (await page.data()).sheet;
  await mp.evaluate(() => {
    const p = getCurrentPages().pop();
    p.setData({ 'form.skillName': '每日收益速览', 'form.skillPrompt': '汇总各电站今日发电与收益，用表格展示' });
    p.saveSkill();
  });
  out.customSkills = (await page.data()).customSkills.length;

  // 4. 告警提问，验证表格分段
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.closeSheet(); p.newChat(); p.ask('当前有哪些设备告警？'); });
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    await sleep(1500);
    const d = await page.data();
    const msgs = d.messages || [];
    const last = msgs[msgs.length - 1];
    if (!d.generating && msgs.length >= 2) {
      out.chatError = !!last.error;
      out.parts = (last.parts || []).map(p => p.type);
      const table = (last.parts || []).find(p => p.type === 'table');
      out.tableNowrap = table ? table.html.includes('white-space:nowrap') : null;
      out.textSample = (last.text || '').slice(0, 120);
      break;
    }
  }

  // 5. 策略优化弹层（不真正提交，避免多发一次大请求）
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.openSheet('strategy'); });
  out.strategySheet = (await page.data()).sheet;
  await mp.evaluate(() => { const p = getCurrentPages().pop(); p.closeSheet(); });

  fs.writeFileSync('test-result-5.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await mp.disconnect();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
