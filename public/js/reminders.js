(function () {
  'use strict';
  const home = document.getElementById('xr-featured');
  const open = document.getElementById('xr-open');
  const bubble = document.getElementById('xy-reminder-float');
  const ball = document.getElementById('xy-ball');
  const detailPage = document.getElementById('plant-detail');
  const homePage = document.getElementById('page-home');
  const stationList = document.getElementById('home-station');
  const heading = bubble.querySelector('.xr-heading > span');
  const screen = document.querySelector('.screen');
  const drawer = document.createElement('section');
  drawer.className = 'xr-drawer'; drawer.hidden = true;
  drawer.setAttribute('role', 'dialog'); drawer.setAttribute('aria-modal', 'true'); drawer.setAttribute('aria-label', '小源提醒中心');
  drawer.innerHTML = '<header class="xr-top"><h2>小源提醒</h2><button type="button" aria-label="关闭提醒">✕</button></header><div class="xr-tabs"><button type="button" data-filter="active" aria-pressed="true">待关注</button><button type="button" data-filter="all" aria-pressed="false">全部记录</button></div><div class="xr-body"></div>';
  document.querySelector('.screen').append(drawer);
  const body = drawer.querySelector('.xr-body');
  let feed = { events: [], stale: false }, filter = 'active', selected = null, busy = false, failed = false;
  const preferencesKey = 'solar-reminders-v1';
  let preferences = {}, lastFocus, context = null, savedBallPosition = null;
  function readPreferences(value) {
    try {
      const saved = JSON.parse(value);
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch { return {}; }
  }
  try { preferences = readPreferences(localStorage.getItem(preferencesKey)); } catch {}
  const make = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text !== undefined) e.textContent = text; return e; };
  const fmt = n => Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 1 });
  const label = e => ['saving-opportunity','storage-upgrade'].includes(e.type) ? '策略建议' : e.level === 'urgent' ? '紧急' : e.level === 'warning' ? '建议关注' : '运营报告';
  const events = () => feed.events.slice();
  function active(e) { const pref = preferences[e.id]; return e.status === 'active' && !(pref?.done && pref.level === e.level) && !(pref?.until > Date.now() && pref.level === e.level); }
  function sorted() {
    const rank = { urgent: 3, warning: 2, info: 1 };
    return events().sort((a, b) => (rank[b.level] - rank[a.level]) || b.createdAt - a.createdAt);
  }
  function save(e, value) {
    preferences[e.id] = { ...value, level: e.level };
    const keys = Object.keys(preferences); for (const key of keys.slice(0, -200)) delete preferences[key];
    try { localStorage.setItem(preferencesKey, JSON.stringify(preferences)); } catch {}
    selected = null; render(); renderBody(); drawer.querySelector('[data-filter][aria-pressed="true"]').focus();
  }
  function tags(e) {
    const row = make('div');
    row.append(make('span', 'xr-tag ' + e.level, label(e)), make('span', 'xr-tag', e.demo ? '仿真演练' : '仿真数据'));
    if (e.status !== 'active') row.append(make('span', 'xr-tag', e.status === 'archived' ? '演示已重置 · 已收起' : '已恢复 / 已结束'));
    else if (preferences[e.id]?.done && preferences[e.id].level === e.level) row.append(make('span', 'xr-tag', '本设备已处理'));
    else if (preferences[e.id]?.until > Date.now() && preferences[e.id].level === e.level) row.append(make('span', 'xr-tag', '本设备稍后提醒'));
    return row;
  }
  function viewingStationList() {
    return !detailPage?.classList.contains('show')&&homePage?.classList.contains('active')&&
      stationList&&stationList.style.display!=='none';
  }
  function featured() {
    const plantId=detailPage?.classList.contains('show')&&typeof pdIdx!=='undefined'?stations[pdIdx]?.pid:null;
    const listing=viewingStationList();
    return sorted().filter(e=>active(e)&&(e.type!=='weather-backup'||listing||e.plantId===plantId));
  }
  function positionBubble() {
    bubble.hidden = context ? !context.visible : !featured().length || !drawer.hidden || document.getElementById('xiaoyuan').classList.contains('open');
    if (bubble.hidden) return;
    const width = bubble.offsetWidth;
    const x = ball.offsetLeft, y = ball.offsetTop, center = x + ball.offsetWidth / 2;
    const left = Math.max(12, Math.min(screen.clientWidth - width - 12, x + ball.offsetWidth - width));
    const below = y - bubble.offsetHeight - 14 < 58;
    bubble.classList.toggle('xr-below', below);
    bubble.style.left = left + 'px';
    bubble.style.top = Math.max(58, Math.min(screen.clientHeight - bubble.offsetHeight - 20, below ? y + ball.offsetHeight + 14 : y - bubble.offsetHeight - 14)) + 'px';
    bubble.style.setProperty('--xr-arrow-x', Math.max(16, Math.min(width - 22, center - left - 5)) + 'px');
  }
  function show(id) { lastFocus = document.activeElement; selected = id || null; drawer.hidden = false; positionBubble(); renderBody(); drawer.querySelector('.xr-top button').focus(); }
  function close() { drawer.hidden = true; selected = null; positionBubble(); if (lastFocus?.isConnected && !bubble.hidden) lastFocus.focus(); }
  // Reminder evidence is already available. Mount both messages in the same turn.
  function openPrepared(key, question, renderAnswer, systemLabel) {
    openXY({scrollToEnd:false});
    document.getElementById('xy-intro').classList.add('hide');
    const chat=document.getElementById('xy-chat');
    chat.classList.add('on');
    let query=[...chat.querySelectorAll('[data-reminder-query]')].find(row=>row.dataset.reminderQuery===key);
    if(!query){
      query=addMsg('user',question);
      query.dataset.reminderQuery=key;
      if(systemLabel){
        query.classList.add('xr-system-query');
        query.querySelector('.bubble').replaceChildren(make('small','xr-query-label',systemLabel),make('span','xr-query-text',question));
      }
      const answer=renderAnswer();
      answer.dataset.reminderId=key;
      const content=answer.querySelector('.bubble').innerText;
      convo.history.push({role:'user',content:systemLabel?systemLabel+'\n'+question:question,reminderId:key},{role:'assistant',content,reminderId:key});
    }
    requestAnimationFrame(()=>{if(query.isConnected)query.scrollIntoView({block:'start'});});
  }
  function chatAbout(e) {
    if(!e)return;
    if(!drawer.hidden)close();
    const prompts={
      'storage-upgrade':'适合增购储能吗？预计能多赚多少？',
      'saving-opportunity':'怎么利用谷充峰放节省电费？',
      'weather-backup':e.status==='active'?(e.title.startsWith('今天')?'今天':'明天')+'有台风，要多留多少备用电？':'这次台风演练建议多留多少备用电？',
      'inverter-risk':'逆变器为什么有过热风险，应如何排查？',
      'temperature':'电池温度偏高，应该怎么办？',
      'weather':'台风来前，要做什么准备？',
      'monthly':(e.report?.month||'上月')+'运营得怎么样？'
    };
    if(e.type==='weather-backup'){
      openPrepared('event:'+e.id,prompts[e.type],()=>renderEventAnswer(e),'系统代问 · '+e.plantName);
    }else openPrepared('event:'+e.id,e.plantName+'，'+(prompts[e.type]||e.title+'是什么情况？'),()=>renderEventAnswer(e));
  }
  function renderEventAnswer(e){
    if(e.type==='weather-backup'){
      const row=addMsg('ai','');
      row.querySelector('.bubble').append(weatherBackupCard(e));
      return row;
    }
    if (['saving-opportunity','storage-upgrade'].includes(e.type)) {
      let answer=e.summary||e.title;
      if(e.type==='storage-upgrade'){
        const u=e.upgrade;
        answer=`按本次演示方案，增配 ${u.addKwh} kWh 储能后，预计年收益从 ${fmt(u.beforeAnnual)} 元提高到 ${fmt(u.afterAnnual)} 元，增加 ${fmt(u.afterAnnual-u.beforeAnnual)} 元；自用率从 ${u.beforeSelf}% 提升到 ${u.afterSelf}%。`;
      }
      const row=addMsg('ai',answer);
      if(e.type==='saving-opportunity') globalThis.StrategyDemo.renderOpportunity(row.querySelector('.bubble'), e.plantId);
      else row.querySelector('.bubble').append(sceneCard(e));
      row.querySelector('.bubble').append(make('p', '', e.advice));
      const actions = make('div', 'xr-actions');
      const optimize = sceneAction(e);
      const later = make('button', '', '30 分钟后提醒');
      later.addEventListener('click', () => { save(e, { until: Date.now() + 1800000 }); later.disabled = true; later.textContent = '已设置稍后提醒'; });
      actions.append(optimize, later); row.querySelector('.bubble').append(actions);
      return row;
    }
    let text = `小源主动提醒 · ${e.demo ? '仿真演练' : '仿真数据'}\n${e.plantName} · ${e.title}\n\n${e.summary}`;
    if (e.risk) text += '\n\n判断依据：'+e.risk.sampleCount+' 个温度采样，覆盖 '+e.risk.observedMinutes+' 个仿真分钟；升温速率 '+(e.risk.rateCPerMinute ?? '暂无')+' ℃/仿真分钟。'+e.risk.method;
    if (e.report) {
      const r = e.report, t = r.totals;
      text += `\n\n仿真用电：${fmt(t.dayLoad)} kWh\n自用率：${r.selfUsePercent === null ? '—' : fmt(r.selfUsePercent) + '%'}\n储能充电 / 放电：${fmt(t.dayChg)} / ${fmt(t.dayDis)} kWh\n统计范围（UTC）：${new Date(r.observedFrom).toISOString().slice(0, 16).replace('T', ' ')} 至 ${new Date(r.observedUntil).toISOString().slice(0, 16).replace('T', ' ')}，${r.partial === false ? '完整月份模型仿真，非真实历史数据' : r.historical ? '90天窗口内时段模型仿真，今天仅截至批次时间' : '非完整自然月统计'}。`;
    }
    text += '\n\n' + e.advice;
    if (e.status !== 'active') text += e.status === 'archived' ? '\n\n演示已重置，这条提醒已收起，历史记录仍可查看。' : '\n\n这条提醒已恢复或结束。';
    if (feed.stale || failed) text += '\n\n当前数据已停更或连接失败，以上是最后观测记录。';
    text += '\n\n你可以继续问我这件事。';
    const row=addMsg('ai',text);
    if (e.risk) {
      const b=row.querySelector('.bubble'); b.replaceChildren();
      b.append(make('strong','','发现 1 个设备存在过热风险'),make('p','',e.plantName+' · '+(e.demo?'仿真演练':'仿真温度观测')),riskChart(e),make('p','','建议优先排查通风、风扇与散热片积尘。'));
      if (feed.stale || failed) b.append(make('small','','数据已停更，以上为最后观测 / 演练记录。'));
      const detail=make('details','xr-risk-advice');detail.append(make('summary','','查看处理建议'),make('p','','判断依据：'+e.risk.sampleCount+' 个温度采样，覆盖 '+e.risk.observedMinutes+' 个仿真分钟。'+e.risk.method),make('p','',e.advice));
      const actions=make('div','xr-actions'), later=make('button','','暂不处理 · 30 分钟后提醒');later.type='button';later.addEventListener('click',()=>{save(e,{until:Date.now()+1800000});later.textContent='已设置稍后提醒';later.disabled=true;});
      actions.append(later);const optimize=make('button','','评估保守充放电方案');optimize.type='button';optimize.addEventListener('click',()=>globalThis.StrategyDemo?.fromReminder('life',e.plantId));actions.append(optimize);b.append(detail,actions);
    }
    if(e.type==='weather'||e.type==='temperature'){
      const backup=e.type==='weather';
      const strategy=make('button','xr-strategy-card xy-sug');
      strategy.type='button';
      const icon=make('span','xy-sug-icon',backup?'ϟ':'♨');
      icon.setAttribute('aria-hidden','true');
      const copy=make('span','xy-sug-copy');
      copy.append(make('strong','',backup?'生成备用电方案':'评估保守充放电方案'),
        make('span','',backup?'按重要负载估算备用电量':'查看高温期间的充放电建议'));
      strategy.append(icon,copy);
      strategy.addEventListener('click',()=>globalThis.StrategyDemo?.fromReminder(backup?'backup':'life',e.plantId));
      row.querySelector('.bubble').append(strategy);
    }
    if (e.report) {
      const attachment = make('a', 'xr-report-file');
      attachment.href = '/api/workspace/reports/' + encodeURIComponent(e.id);
      
      attachment.append(make('strong', '', '▤ 查看完整报告（HTML）'), make('span', '', `${e.plantName} · ${e.report.month} · 可打印保存为 PDF`));
      row.querySelector('.bubble').append(attachment);
      if(e.demo) row.querySelector('.bubble').prepend(reportHero(e));
    }
    return row;
  }
  function riskChart(e) {
    const r=e.risk, box=make('div','xr-risk-chart');
    box.append(make('strong','','逆变器过热风险 · '+e.deviceId));
    const points=(r.points||[]).filter(p=>Number.isFinite(p.utc)&&Number.isFinite(p.temperature));
    const now=e.simUtc, start=points[0]?.utc ?? now-600000, end=Math.max(now+60000,r.forecastUtc||now);
    const x=t=>32+Math.max(0,Math.min(1,(t-start)/Math.max(60000,end-start)))*266;
    const y=t=>113-Math.max(0,Math.min(100,t))*0.9;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 320 144');svg.setAttribute('role','img');
    svg.setAttribute('aria-label','逆变器温度观测与线性趋势外推；当前 '+r.currentC+' 摄氏度');
    svg.innerHTML=[20,40,70,90].map(t=>'<line x1="32" y1="'+y(t)+'" x2="298" y2="'+y(t)+'" stroke="var(--chart-grid)"/><text x="2" y="'+(y(t)+4)+'" font-size="10" fill="var(--chart-axis)">'+t+'℃</text>').join('')+
      '<line x1="32" y1="'+y(70)+'" x2="298" y2="'+y(70)+'" stroke="var(--red)" stroke-dasharray="4 4"/>'+
      '<polyline fill="none" stroke="var(--chart-solar)" stroke-width="2.5" points="'+points.map(p=>x(p.utc)+','+y(p.temperature)).join(' ')+'"/>'+
      (r.forecastUtc?'<line x1="'+x(now)+'" y1="'+y(r.currentC)+'" x2="'+x(r.forecastUtc)+'" y2="'+y(70)+'" stroke="var(--red)" stroke-width="2" stroke-dasharray="5 4"/>':'')+
      '<circle cx="'+x(now)+'" cy="'+y(r.currentC)+'" r="4" fill="var(--chart-tariff)"/>'+
      '<text x="32" y="135" font-size="10" fill="var(--chart-axis)">观测</text><text x="218" y="135" font-size="10" fill="var(--chart-axis)">'+(r.forecastUtc?'预计 +'+r.etaMinutes+' 分钟':'当前')+'</text>';
    box.append(svg,make('div','xr-risk-current','当前 '+r.currentC+'℃ · '+(r.rateCPerMinute!==null?'升温 '+r.rateCPerMinute+'℃/仿真分钟':'待持续观测')),
      make('small','',r.currentC>=r.thresholdC?'已达到 70℃ 演示阈值，请优先排查。':'若趋势持续，预计约 '+r.etaMinutes+' 个仿真分钟后达到 70℃ 演示阈值。'),
      make('small','', (e.demo?'本案例为手动启动的温升演练。':'实线为已收到的模拟温度采样。')+'虚线为线性外推，非已发生数据；阈值以厂家规范为准。'));
    return box;
  }
  function sceneAction(e) {
    const button=make('button','',e.type==='storage-upgrade'?'查看详情':'去优化');
    button.type='button';
    button.addEventListener('click',()=>{
      if(e.type==='storage-upgrade'){
        showStorageProduct(e,button);
        return;
      }
      close();
      globalThis.StrategyDemo?.optimize(e.plantId);
    });return button;
  }
  function showStorageProduct(e,trigger){
    const layer=make('section','xr-product-layer');layer.setAttribute('role','dialog');layer.setAttribute('aria-modal','true');layer.setAttribute('aria-label','户用储能设备详情');
    const panel=make('div','xr-product-panel'),head=make('header','xr-top'),dismiss=make('button','','✕');dismiss.type='button';dismiss.setAttribute('aria-label','关闭设备详情');
    const exit=()=>{layer.remove();if(trigger.isConnected)trigger.focus();};dismiss.addEventListener('click',exit);head.append(make('h2','','户用储能设备'),dismiss);
    const content=make('div','xr-product-content'),visual=make('div','xr-product-visual');
    visual.innerHTML='<svg viewBox="0 0 280 210" role="img" aria-label="户用储能电池设备示意图"><ellipse cx="145" cy="192" rx="88" ry="10" fill="#d9e6ee"/><path d="M87 20h114l16 12v146l-16 13H87z" fill="#e3e9ec" stroke="#bbcbd6"/><rect x="67" y="20" width="134" height="171" rx="12" fill="#fff" stroke="#b7c9d6" stroke-width="2"/><rect x="78" y="32" width="112" height="32" rx="6" fill="#f0f5f8"/><circle cx="91" cy="48" r="3" fill="#29bb7f"/><text x="102" y="52" font-size="10" fill="#526c82">HOME ENERGY</text><path d="M78 78h112M78 132h112" stroke="#dce6ed" stroke-width="2"/><path d="m139 92-15 22h12l-6 17 22-26h-13l6-13z" fill="#4a9d79"/><path d="M88 161h44M88 168h44M88 175h44" stroke="#ccd8df" stroke-width="2"/></svg>';
    const capacity=e.upgrade?.addKwh||10;
    content.append(visual,make('span','xr-product-tag','户用储能 · 推荐方案'),make('h3','','家庭智慧储能系统'),make('p','',`推荐配置 ${capacity} kWh · ${e.plantName}`));
    const specs=make('div','xr-scene-grid');for(const [value,label]of [[capacity+' kWh','演示配置容量'],['光储协同','提升光伏自用']]){const tile=make('div','xr-scene-tile');tile.append(make('strong','',value),make('p','',label));specs.append(tile);}
    content.append(specs,make('p','','白天储存富余光伏电量，晚间为家庭供电。安装商可进一步评估设备兼容性、安装条件及容量方案。'),make('small','xr-product-note','设备图与配置仅为演示示意，具体型号、报价和安装方案以安装商评估为准。'));
    const footer=make('div','xr-product-footer'),consent=make('button','xr-product-consent','同意安装商联系我'),status=make('p','xr-product-note','演示模式：点击后仅展示意向登记结果，不发送联系方式。');consent.type='button';status.setAttribute('role','status');
    consent.addEventListener('click',()=>{consent.textContent='✓ 已登记联系意向';consent.disabled=true;status.textContent='已登记成功（演示），安装商联系流程已展示；未实际提交或发送联系方式。';});
    footer.append(consent,status);panel.append(head,content,footer);layer.append(panel);screen.append(layer);dismiss.focus();
    layer.addEventListener('click',event=>{if(event.target===layer)exit();});
    layer.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();exit();}if(event.key==='Tab'){const last=consent.disabled?dismiss:consent;if(event.shiftKey&&document.activeElement===dismiss){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();dismiss.focus();}}});
  }
  document.addEventListener('click',event=>{
    const link=event.target.closest?.('a[href^="/api/workspace/reports/"]');
    if(!link || !link.closest('#xy-chat')) return;
    event.preventDefault();
    ReportReader.open('电站运营月报',body=>{
      const frame=make('iframe','report-month-frame');
      frame.title='电站运营月报';
      frame.src=link.href;
      body.append(frame);
    });
  });
  function reportHero(e){
    const r=e.report,box=make('div','xr-scene');box.append(make('strong','',r.month+' 运营报告'),make('p','','▤ 上月关键数据'));
    const grid=make('div','xr-metrics');
    for(const [value,label] of [[fmt(r.totals.dayPv)+' kWh','发电量'],[r.currency+fmt(r.totals.dayRev),'收益'],[r.selfUsePercent===null?'—':fmt(r.selfUsePercent)+'%','自用率']]){const tile=make('div','',value);tile.append(make('span','',label));grid.append(tile);}
    box.append(grid,make('small','',r.demoFixture?'固定演示样例 · 非该电站历史统计':'模型仿真历史 · 非真实结算'));return box;
  }
  function sceneCard(e) {
    const box=make('div','xr-scene'),grid=make('div','xr-scene-grid');
    if(e.type==='storage-upgrade'){
      const u=e.upgrade;
      for(const [title,annual,self] of [['当前 · 仅光伏',u.beforeAnnual,u.beforeSelf],['推荐 · 光伏 + 储能 '+u.addKwh+' kWh',u.afterAnnual,u.afterSelf]]){
        const tile=make('div','xr-scene-tile');tile.append(make('strong','',title),make('div','xr-scene-symbol',title.startsWith('当前')?'☀':'ϟ'),make('p','',`年收益 ¥${fmt(annual)}`),make('p','',`自用率 ${self}%`));grid.append(tile);
      }
      box.append(make('strong','','储能扩容前后对比'),grid,make('small','','固定演示方案假设，非当前电站测算或报价。'));
    }return box;
  }
  function weatherSnooze(e){
    const button=make('button','','稍后提醒');
    button.type='button';
    button.addEventListener('click',()=>{
      save(e,{until:Date.now()+1800000});button.disabled=true;button.textContent='已设置稍后提醒';
    });
    return button;
  }
  function weatherBackupCard(e){
    const box=make('article','xr-weather-reserve'),b=e.backup,period=b||e.assessment;
    if(!Number.isFinite(period?.riskAt)){box.append(make('p','','历史天气演练已结束。'));return box;}
    const when=make('div','xr-weather-when');
    when.append(make('strong','','台风阴雨 · '+period.date+' 10:00–16:00'),make('span','xr-tag xr-weather-tag','演练'));
    if(e.assessment){
      const actions=make('div','xr-actions');actions.append(weatherSnooze(e));
      box.append(when,make('strong','xr-weather-title','本次备电评估'),
        make('p','','台风伴随阴雨，光伏出力预计偏低，部分时段可能几乎没有发电。'),
        make('p','',e.assessment.reason),actions);
      return box;
    }
    const fmt2=n=>n.toLocaleString('zh-CN',{maximumFractionDigits:2});
    const activeNow=()=>!failed&&!feed.stale&&events().some(current=>current.id===e.id&&current.status==='active');
    const delta=b.reserveKwh-b.baselineKwh;
    const duration=kwh=>fmt2(kwh/b.criticalKw)+' 小时';
    const price=new Intl.NumberFormat('zh-CN',{style:'currency',currency:b.currency}).format(Math.abs(b.extraCost));
    const cost=b.extraCost>0?'预计多花 '+price:b.extraCost<0?'预计少花 '+price:'预计电费持平';
    const source={solar:'用光伏余电补足',offpeak:'优先用光伏余电和低谷时段补足',anytime:'利用光伏余电与并网余量提前补足'}[b.mode];
    const metrics=make('div','xr-weather-compare');
    for(const [name,kwh] of [['现有策略',b.baselineKwh],['临时备电优先',b.reserveKwh]]){
      const item=make('div');
      item.append(make('span','',name),make('strong','',duration(kwh)),make('small','','可用备用电 '+fmt2(kwh)+' 度'));
      metrics.append(item);
    }
    const preparation=e.status==='active'&&!e.title.startsWith('今天')?'今晚':'提前';
    box.append(when,make('strong','xr-weather-title','建议'+preparation+'多留 '+fmt2(delta)+' 度备用电'),
      make('p','',`台风伴随阴雨，光伏发电可能明显减少。若遇停电，按光伏暂时没有发电、重要负载 ${fmt2(b.criticalKw)} kW 估算：`),metrics,
      make('p','',source+'，'+cost+'。'));
    if (b.reserveKwh < b.criticalKw*6-.005)
      box.append(make('p','xr-weather-short','预计无法覆盖完整风险时段，可保障约 '+duration(b.reserveKwh)+'。'));
    const actions=make('div','xr-actions'),view=make('button','','查看备电方案'),later=weatherSnooze(e);
    view.type='button';view.setAttribute('aria-expanded','false');
    const plan=make('section','xr-weather-plan'),accept=make('button','','确认采用（演练）'),status=make('p','xr-weather-status');
    plan.hidden=true; accept.type='button'; status.setAttribute('role','status');
    actions.append(view,later);
    const cycleText=b.extraCycles>0?'预计增加 ':b.extraCycles<0?'预计减少 ':'预计增加 ';
    const cycles=Math.abs(b.extraCycles).toLocaleString('zh-CN',{maximumFractionDigits:4});
    plan.append(make('strong','','临时备电方案'),make('p','',`在 ${b.date} 10:00 前备好 ${fmt2(b.reserveKwh)} 度可用电，保留至 16:00。到期自动恢复原策略。`),
      make('p','',cycleText+cycles+' 次等效循环。电费按演练电价和模拟购售电差额估算。'),
      make('small','',e.advice),accept,status);
    view.addEventListener('click',()=>{
      plan.hidden=!plan.hidden;
      view.textContent=plan.hidden?'查看备电方案':'收起备电方案';
      view.setAttribute('aria-expanded',String(!plan.hidden));
      if(!plan.hidden&&!activeNow()&&!status.textContent)status.textContent='该建议已结束或电站数据待同步。';
    });
    const id=e.id.replace(/[^\w-]/g,'-');
    accept.addEventListener('click',async()=>{
      if(!activeNow()){status.textContent='该建议已结束或电站数据待同步。';return;}
      accept.disabled=true;status.textContent='正在提交给仿真管理面…';
      try{
        let command=(await AppBridge.command({id,type:'weather-reserve',plantId:e.plantId,reminderId:e.id})).command;
        const deadline=Date.now()+32000;
        while(command?.status==='pending'&&Date.now()<deadline){
          await new Promise(resolve=>setTimeout(resolve,1200));
          command=await AppBridge.acknowledgment(id)||command;
        }
        if(command?.status==='done'&&command.ok){
          status.textContent=command.msg;accept.textContent='已采用（演练）';later.disabled=true;void poll();return;
        }
        status.textContent=command?.status==='done'?command.msg:'暂未确认结果，请在管理面重新发起演练核对。';
        if(command?.status==='done'||command?.status==='expired')return;
      }catch(error){status.textContent=error.message;}
      accept.disabled=false;
    });
    const footer=make('section','xr-weather-footer');
    const activate=make('button','xr-weather-activate','开通 AI 光储');
    const arrow=make('span','','›');arrow.setAttribute('aria-hidden','true');activate.append(arrow);
    const offer=make('p','xr-weather-offer','开通入口预览 · AI 光储结合备电需求、电费和电池循环生成策略建议。');
    activate.type='button';activate.setAttribute('aria-expanded','false');offer.hidden=true;
    activate.addEventListener('click',()=>{
      offer.hidden=!offer.hidden;
      activate.setAttribute('aria-expanded',String(!offer.hidden));
    });
    footer.append(make('p','','如果想用更好的策略，开通 AI 光储。'),activate,offer);
    box.append(actions,plan,footer);
    return box;
  }
  function eventCard(e) {
    const card = make('article', 'xr-event');
    card.append(tags(e), make('h3', '', e.title), make('small', '', e.plantName), make('p', '', e.summary));
    if (e.report) {
      const report = e.report, t = report.totals, grid = make('div', 'xr-metrics');
      for (const [value, name] of [[fmt(t.dayPv) + ' kWh', '观测发电'], [report.currency + fmt(t.dayRev), '观测收益'], [fmt(t.dayLoad) + ' kWh', '观测用电'], [report.selfUsePercent === null ? '—' : fmt(report.selfUsePercent) + '%', '观测自用率'], [fmt(t.dayChg) + ' kWh', '储能充电'], [fmt(t.dayDis) + ' kWh', '储能放电']]) {
        const metric = make('div', '', value); metric.append(make('span', '', name)); grid.append(metric);
      }
      card.append(grid, make('small', '', `统计时间（UTC）：${new Date(report.observedFrom).toISOString().slice(0, 16).replace('T', ' ')} 至 ${new Date(report.observedUntil).toISOString().slice(0, 16).replace('T', ' ')} · ${report.samples} ${report.historical ? '个积分步，' + (report.partial === false ? '完整月份模型仿真。' : '90天窗口内时段仿真。') : '个快照，非完整自然月统计。'}`));
    }
    if (e.risk) card.append(riskChart(e));
    if (e.type === 'saving-opportunity') globalThis.StrategyDemo?.renderOpportunity(card, e.plantId);
    if(e.type==='storage-upgrade') card.append(sceneCard(e));
    card.append(make('p', '', e.advice));
    if (e.simUtc) card.append(make('small', '', '事件仿真时间（UTC）：' + new Date(e.simUtc).toISOString().slice(0, 16).replace('T', ' ')));
    const actions = make('div', 'xr-actions');
    const ask = make('button', '', e.risk ? '查看处理建议' : e.report ? '请小源解读' : '问小源怎么做'); ask.type = 'button';
    ask.addEventListener('click', () => chatAbout(e));
    actions.append(ask);
    if (e.type === 'saving-opportunity') {
      ask.textContent = '请小源解读';
      const optimize = make('button', '', '去优化');
      optimize.addEventListener('click', () => { close(); globalThis.StrategyDemo?.optimize(e.plantId); });
      actions.append(optimize);
    }
    if(e.type==='storage-upgrade')actions.append(sceneAction(e));
    if(['weather','temperature','inverter-risk'].includes(e.type)){
      const strategy=make('button','',e.type==='weather'?'生成备用电方案':'评估保守充放电方案');strategy.type='button';strategy.addEventListener('click',()=>{if(!globalThis.StrategyDemo)return;close();StrategyDemo.fromReminder(e.type==='weather'?'backup':'life',e.plantId);});actions.append(strategy);
    }
    if (e.status === 'active') {
      const later = make('button', '', '30 分钟后提醒'), done = make('button', '', '本设备已处理'); later.type = done.type = 'button';
      later.addEventListener('click', () => save(e, { until: Date.now() + 1800000 }));
      done.addEventListener('click', () => save(e, { done: true })); actions.append(later, done);
    }
    card.append(actions); return card;
  }
  function renderBody() {
    if (drawer.hidden) return;
    // Poll updates must not destroy a keyboard user's currently focused action.
    body.replaceChildren();
    body.append(make('div', 'xr-notice', (failed ? '提醒服务连接失败，以下为最后加载记录。' : feed.stale ? '管理端数据已停更，以下为最后观测，不能代表当前设备状态。' : '服务器规则已启用，运行数据更新时自动判断。') + ' 仿真天气不是实际预报。处理和稍后提醒仅对本设备生效。'));
    const list = sorted().filter(e => selected ? e.id === selected : filter === 'all' || active(e));
    if (!list.length) body.append(make('p', 'xr-empty', filter === 'all' ? '还没有提醒记录。温度持续偏高、仿真跨月或管理端发起天气演练时，小源会在这里提醒你。' : '当前没有待关注事项，可到“全部记录”查看已处理或已结束的提醒。'));
    for (const e of list) body.append(eventCard(e));
  }
  function previewButton(title, summary, onOpen, plantName) {
    const preview = make('button', 'xr-preview');
    preview.type = 'button';
    if (plantName) preview.append(make('span', 'xr-weather-preview-plant', plantName));
    preview.append(make('strong', '', title), make('p', '', summary));
    preview.addEventListener('click', onOpen);
    return preview;
  }
  function createRecommendationBubble() {
    const element = make('aside', 'xr-float');
    element.hidden = true;
    element.setAttribute('aria-label', '小源主动推荐');
    const header = heading.parentElement.cloneNode(true);
    header.firstElementChild.textContent = '小源主动推荐';
    const action = header.querySelector('button'), count = action.querySelector('span');
    action.removeAttribute('id');
    action.firstChild.textContent = '去对话 ';
    count.removeAttribute('id');
    count.textContent = '(1)';
    let openRecommendation;
    const openChat = () => openRecommendation();
    action.addEventListener('click', openChat);
    const preview = previewButton('', '', openChat);
    const title = preview.firstElementChild, summary = preview.lastElementChild;
    const content = make('div');
    content.setAttribute('aria-live', 'polite');
    content.append(preview);
    element.append(header, content);
    return {
      element,
      show(titleText, summaryText, onOpen) {
        openRecommendation = onOpen;
        if (title.textContent !== titleText) title.textContent = titleText;
        if (summary.textContent !== summaryText) summary.textContent = summaryText;
        element.hidden = false;
      },
      hide() { element.hidden = true; },
    };
  }
  function render() {
    if(context){heading.textContent='小源提醒';document.getElementById('xr-count').textContent=context.attention?'(1)':'';document.getElementById('xr-open').firstChild.textContent=(context.actionLabel||'去对话')+' ';home.replaceChildren();const preview=make('button','xr-preview');preview.type='button';preview.append(make('strong','',context.title),make('p','',context.summary));preview.onclick=()=>context?.onOpen();home.append(preview);positionBubble();return;}
    document.getElementById('xr-open').firstChild.textContent='去对话 ';
    const list = featured(), urgent = list[0];
    heading.textContent=urgent?.type==='weather-backup'?'小源主动推荐':'小源提醒';
    document.getElementById('xr-count').textContent = list.length ? `(${list.length})` : '';
    home.replaceChildren();
    if (urgent) {
      const weather = urgent.type === 'weather-backup';
      const summary = weather ? '10:00–16:00 光伏出力预计偏低，部分时段可能几乎没有发电。' : urgent.summary;
      home.append(previewButton(urgent.title, summary, () => chatAbout(urgent), weather && viewingStationList() ? urgent.plantName : ''));
    }
    if ((failed || feed.stale) && urgent) home.append(make('p', 'xr-empty', failed ? '连接失败 · 最后记录' : '数据停更 · 最后观测'));
    positionBubble();
    if (!body.contains(document.activeElement)) renderBody();
  }
  async function poll() {
    if (busy) return; busy = true;
    try { feed = await WorkspaceClient.request('reminders', { signal: AbortSignal.timeout(10000) }); feed.events=feed.events.map(e=>e.type==='storage-upgrade'?{...e,advice:'扩容容量、收益与自用率为演示方案假设。可查看户用储能设备详情，并选择是否同意安装商联系。'}:e); failed = false; }
    catch { failed = true; }
    finally { busy = false; render(); }
  }
  open.addEventListener('click', () => context ? context.onOpen() : chatAbout(featured()[0]));
  document.getElementById('xr-history').addEventListener('click', event => { event.preventDefault(); closeAppMenu(); show(); });
  new MutationObserver(positionBubble).observe(ball, { attributes: true, attributeFilter: ['style'] });
  new MutationObserver(positionBubble).observe(document.getElementById('xiaoyuan'), { attributes: true, attributeFilter: ['class'] });
  const scopeObserver=new MutationObserver(render);
  for(const page of [detailPage,homePage])if(page)scopeObserver.observe(page,{attributes:true,attributeFilter:['class']});
  if(stationList)scopeObserver.observe(stationList,{attributes:true,attributeFilter:['style']});
  new ResizeObserver(positionBubble).observe(screen);
  drawer.querySelector('.xr-top button').addEventListener('click', close);
  for (const button of drawer.querySelectorAll('[data-filter]')) button.addEventListener('click', () => {
    filter = button.dataset.filter; selected = null;
    for (const other of drawer.querySelectorAll('[data-filter]')) other.setAttribute('aria-pressed', String(other === button));
    renderBody();
  });
  drawer.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    if (event.key !== 'Tab') return;
    const nodes = [...drawer.querySelectorAll('button')].filter(e => !e.disabled), first = nodes[0], last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  globalThis.addEventListener?.('storage',e=>{
    if(e.key==='solar-reminder-change')void poll();
    if(e.key===preferencesKey){preferences=readPreferences(e.newValue);render();}
  });
  void poll(); setInterval(poll, 5000);
  globalThis.SolarReminders = Object.freeze({
    openPrepared,
    createRecommendationBubble,
    setContext(value){
      if(!context&&!value)return;
      if(!context&&value)savedBallPosition={left:ball.style.left,top:ball.style.top};
      context=value;
      ball.classList.toggle('co-context-ball',Boolean(value));
      bubble.classList.toggle('co-context-bubble',Boolean(value));
      ball.classList.toggle('xr-context-ball',Boolean(value));
      bubble.classList.toggle('xr-context-bubble',Boolean(value));
      ball.classList.toggle('xr-has-attention',Boolean(value?.attention));
      if(value?.anchor==='bottom-right'){
        ball.style.left=Math.max(6,screen.clientWidth-ball.offsetWidth-16)+'px';
        ball.style.top=Math.max(58,screen.clientHeight-ball.offsetHeight-108)+'px';
      }else if(!value&&savedBallPosition){
        ball.style.left=savedBallPosition.left;ball.style.top=savedBallPosition.top;savedBallPosition=null;
      }
      render();
    },
    openContext(){if(!context)return false;context.onOpen();return true;},
    clearContext(owner){if(context?.owner===owner)globalThis.SolarReminders.setContext(null);},
    refresh: render,
    replaySaving() {
      const event=sorted().find(e=>e.type==='saving-opportunity'&&e.status==='active');
      if(!event){toast('请在仿真管理面点击“省钱机会 · 谷充峰放”触发提醒');return;}
      delete preferences[event.id];
      try { localStorage.setItem(preferencesKey, JSON.stringify(preferences)); } catch {}
      render(); show(event.id);
    }
  });
})();
