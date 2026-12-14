import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
function ui(command,publicDir='../public',initial=null){
 const store=new Map(),notes=[],timers=[],modelQuestions=[];let acknowledgment=null;
 if(initial)store.set('solar-strategy-demo-v1',JSON.stringify(initial));
 class Element{
  constructor(tag='div'){this.tag=tag;this.children=[];this.dataset={};this.style={};this.listeners={};this.className='';this._text='';this.classList={add:()=>{},remove:()=>{}};}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}set textContent(v){this._text=String(v);this.children=[];}
  append(...nodes){this.children.push(...nodes);}prepend(...nodes){this.children.unshift(...nodes);}replaceChildren(...nodes){this._text='';this.children=nodes;}setAttribute(){}addEventListener(k,f){this.listeners[k]=f;}
  descendants(){return this.children.flatMap(c=>[c,...c.descendants()]);}querySelectorAll(s){return this.descendants().filter(e=>s==='[data-so-id]'?!!e.dataset.soId:s.startsWith('.')?e.className.split(' ').includes(s.slice(1)):e.tag===s);}
  querySelector(s){return this.querySelectorAll(s)[0];}after(){}focus(){}scrollIntoView(){}
 }
 const screen=new Element(),chat=new Element(),input=new Element('textarea'),extra=new Element();
 screen.append(chat);input.value='';
 const doc={activeElement:null,createElement:t=>new Element(t),createElementNS:(_,t)=>new Element(t),getElementById:id=>id==='xy-chat'?chat:id==='xy-input'?input:extra,querySelector:s=>s==='.screen'?screen:screen.querySelector(s),querySelectorAll:s=>screen.querySelectorAll(s)};
 const context=vm.createContext({document:doc,PLANTS:[{id:'P1',name:'测试站',batKw:100,batHours:2.15,soc:10,socMin:10,socMax:98,cfg:{batKwh:215,pvKwp:120,loadPeak:70,gridKw:120,eff:.96}}],xyScope:'all',convoId:'first',localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},toast:t=>notes.push(t),openXY(){},setInterval:f=>timers.push(f),requestAnimationFrame:f=>f(),crypto:{randomUUID:()=> 'test-'+Math.random().toString(36).slice(2)},AppBridge:{command,acknowledgment:async()=>acknowledgment},addMsg:(role,text)=>{const row=new Element(),bubble=new Element();row.className='msg '+role;bubble.className='bubble';bubble.textContent=text;row.append(bubble);chat.append(row);return row;},
  performance, generating:false,pendingImgs:[],renderAttach(){},detectLang:()=> 'zh',curLang:'zh',lastAsk:'',
  timeLocalAnswer:fn=>fn(),confirmBillTariff:()=>false,handlePlantChart:()=>false,askModel:q=>modelQuestions.push(q),showAnswerTime(){}});
 const read=file=>fs.readFileSync(new URL(publicDir+'/js/'+file,import.meta.url),'utf8');
 for(const file of ['strategy-model.js','strategies.js'])vm.runInContext(read(file),context);
 const monitor=read('monitor.js');
 vm.runInContext(monitor.slice(monitor.indexOf('async function askLLM('),monitor.indexOf('function newChat(')),context);
 const click=async text=>{const b=screen.querySelectorAll('button').find(b=>b.textContent===text&&!b.hidden);assert.ok(b,text);if(!b.disabled)await (b.listeners.click||b.onclick)();};
 return {context,screen,chat,input,notes,store,click,modelQuestions,
  send:text=>{input.value=text;return context.sendMsg();},
  renderProduction(plan){
   const production=read('production-strategy.js');
   vm.runInContext("const KEY='xy-production-strategy:'; const stations=[]; const pdIdx=0;"+production.slice(production.indexOf('  function renderPlan('),production.indexOf('  async function run(')),context);
   context.renderPlan(plan,0);
  },
  tick:async()=>{for(const f of timers)f();await new Promise(r=>setImmediate(r));},ack:value=>acknowledgment=value};
}
const records=u=>JSON.parse(u.store.get('solar-strategy-demo-v1')||'{"applied":{}}').applied;
test('demonstration works without a connected station and supports local revocation',async()=>{
 const u=ui(async()=>assert.fail('a local demonstration must not submit a command'));
 u.context.PLANTS.length=0;
 u.context.AppBridge=undefined;
 u.context.StrategyDemo.optimizeBackup('demo');
 const initialButton=u.screen.querySelector('.so-primary');
 await u.click('发送确认');
 assert.match(u.screen.textContent,/已生效（演示）/);
 assert.equal(records(u)['demo:demo'].plantName,'演示电站');
 assert.equal(records(u)['demo:demo'].params.mode,'backup');
 initialButton.listeners.click();
 assert.equal(Object.keys(records(u)).length,1);
 const reopened=ui(async()=>assert.fail('a saved demonstration must stay local'),'../public',{previous:{},applied:records(u)});
 reopened.context.StrategyDemo.manageApplied();
 assert.match(reopened.screen.textContent,/演示电站.*已生效（演示）/s);
 await reopened.click('查看方案');
 assert.match(reopened.screen.querySelector('.so-backup').textContent,/已生效（演示）/);
 await reopened.click('撤销策略');
 assert.equal(Object.keys(records(reopened)).length,0);
 assert.match(reopened.screen.textContent,/已撤销（演示）/);
});
test('a prior real pending dispatch neither blocks nor gets overwritten by a local demonstration',async()=>{
 const previous={id:'legacy',plantId:'P1',plantName:'测试站',commandId:'in-flight',status:'pending',appliedAt:Date.now()};
 const u=ui(async()=>assert.fail('a local demonstration must not submit a command'),'../public',{previous:{},applied:{P1:previous}});
 u.context.StrategyDemo.optimize('P1');
 await u.click('发送确认');
 assert.match(u.screen.textContent,/已生效（演示）/);
 assert.deepEqual(records(u).P1,previous);
 assert.equal(records(u)['demo:P1'].params.mode,'arbitrage');
 await u.click('撤销策略');
 assert.deepEqual(records(u),{P1:previous});
 u.ack({status:'done',ok:true,msg:'管理端确认先前的策略'});
 await u.tick();
 assert.equal(records(u).P1.status,'done');
});

test('the explicit life-first strategy applies in demonstration through the generic confirmation card',async()=>{
 const u=ui(async()=>assert.fail('a local demonstration must not submit a command'));
 assert.equal(u.context.StrategyDemo.handle('请生成电池寿命优先的充放电策略'),true);
 await u.click('发送确认');
 assert.equal(records(u)['demo:P1'].params.mode,'life');
 assert.match(u.screen.querySelector('.so-life').textContent,/已生效（演示）/);
});

test('explicit SOC profit queries show the 30-day comparison and apply only on confirmation',async()=>{
 const calls=[],u=ui(async c=>{calls.push(c);return {command:{id:c.id,status:'pending'}};});
 const handle=query=>u.context.StrategyDemo.handle(query);
 assert.equal(handle('针对「测试站」，储能SOC在20~80区间之内收益最优，帮我设置下'),true);
 const card=u.screen.querySelector('.so-soc-comparison');
 assert.ok(card);
 for(const text of ['个性化 AI 光储策略','未来30天策略效果预测','原有策略','调整后策略','全区间','20%～80%','预计月收益','预计等效循环次数','策略解读']){
  assert.ok(card.textContent.includes(text),text);
 }
 assert.match(card.textContent,/¥[\d,.]+元\/月/);
 assert.match(card.textContent,/[\d.]+次\/月/);
 assert.equal(calls.length,0);
 await u.click('发送确认');
 assert.equal(calls.length,0);
 assert.deepEqual([records(u)['demo:P1'].params.min,records(u)['demo:P1'].params.max],[20,80]);
 assert.match(card.textContent,/演示策略已生效/);
 assert.equal(handle('SOC 65.5%～90%区间，同时收益最优。'),true);
 const second=u.screen.querySelectorAll('.so-soc-comparison').at(-1);
 assert.ok(second.textContent.includes('65.5%～90%'));
 assert.equal(second.querySelectorAll('.so-range-fill').at(-1).style.width,'24.5%');
 assert.equal(handle('SOC 40%～42%区间，同时收益最优。'),true);
 assert.equal(u.screen.querySelectorAll('.so-soc-comparison').length,2);
 assert.ok(u.screen.textContent.includes('SOC上下限至少相差5个百分点'));
});

for(const publicDir of ['../public','../public/wechat'])test('battery life request activates the balanced demonstration in '+publicDir,async()=>{
 const calls=[],u=ui(async c=>{calls.push(c);return {command:{id:c.id,status:'pending'}};},publicDir);
 const {handle}=u.context.StrategyDemo;
 const query='我像电池寿命长一点，你帮我重新设置下充放电策略';
 assert.equal(handle('针对「未知电站」，'+query),true);
 assert.equal(u.screen.querySelector('.so-balanced'),undefined);
 assert.equal(handle(query),true);
 const card=u.screen.querySelector('.so-balanced');
 assert.match(u.screen.textContent,/建议将充放电策略调整为收益均衡偏好/);
 assert.match(card.textContent,/预计每月减少 6 次电池等效循环/);
 assert.match(card.textContent,/是否确认执行该策略/);
 assert.equal(calls.length,0);
 const dismissedButton=card.querySelector('.so-primary');
 await u.click('暂不执行');
 dismissedButton.listeners.click();
 assert.equal(calls.length,0);
 assert.match(card.textContent,/已暂不执行/);
 assert.equal(handle(query),true);
 await u.click('发送确认');
 assert.equal(calls.length,0);
 const {mode,min,max}=records(u)['demo:P1'].params;
 assert.deepEqual([mode,min,max],['balanced',30,70]);
 const activeCard=u.screen.querySelectorAll('.so-balanced').at(-1);
 assert.match(activeCard.textContent,/演示策略已生效/);
});

test('scheduled backup shows a draft and immediately demonstrates dispatch after approval',async()=>{
 const calls=[],u=ui(async c=>{calls.push(c);return {command:{id:c.id,status:'pending'}};});
 const {handle,handleConfirmation}=u.context.StrategyDemo;
 const query='明天10点到16点停电，给我多留备用电，重要负载2kW';
 assert.equal(handle(query),true);
 assert.match(u.screen.textContent,/15 度可用电.*重要负载供电 · 2 kW/s);
 assert.match(u.screen.textContent,/回复「确认」/);
 const draft=u.screen.querySelector('.so-backup-card');
 assert.ok(draft.querySelector('svg'));
 assert.ok(draft.textContent.includes('发送确认'));
 await u.tick();
 assert.equal(draft.querySelector('.so-backup-status').textContent,'待确认');
 assert.equal(calls.length,0);
 await u.send('OK');
 assert.equal(handleConfirmation('OK'),false);
 assert.equal(calls.length,0);
 const {backup}=records(u)['demo:P1'];
 assert.match(backup.date,/^\d{4}-\d{2}-\d{2}$/);
 assert.deepEqual([backup.start,backup.end,backup.reserveKwh],[10,16,15]);
 const card=u.screen.querySelector('.so-backup-result');
 assert.equal(card,draft);
 for(const text of ['稳定供电策略','已下发','15 度可用电','10:00–16:00','能量分析','负载','储能','电网']){
  assert.ok(card.textContent.includes(text),text);
 }
 const chart=card.querySelector('svg').innerHTML;
 assert.match(chart,/so-backup-storage-series/);
 assert.match(chart,/so-backup-grid-series/);
 assert.match(chart,/so-backup-load-series/);
 await u.tick();
 assert.equal(card.querySelector('.so-backup-status').textContent,'已下发（演示）');
});

for(const publicDir of ['../public','../public/wechat'])test('holiday confirmation saves the selected dates and simulates transitions in '+publicDir,async()=>{
 const calls=[],u=ui(async c=>{calls.push(c);return {command:{id:c.id,status:'pending'}};},publicDir);
 const {handle}=u.context.StrategyDemo;
 u.context.SIMSTATE={time:{anchored:true,utc:Date.parse('2026-12-08T12:00:00+08:00')}};
 assert.equal(handle('明天工厂放假三天'),true);
 const first=u.screen.querySelector('.so-holiday');
 assert.match(first.textContent,/12月9日 00:00 起 · 连续 3 天/);
 assert.match(first.textContent,/12月12日 00:00 自动恢复原策略/);
 assert.match(first.textContent,/预计少留 14 度/);
 assert.match(first.textContent,/待确认/);
 assert.equal(calls.length,0);
 const dismissedButton=first.querySelector('.so-primary');
 await u.click('暂不调整');
 dismissedButton.listeners.click();
 assert.equal(calls.length,0);
 assert.match(first.textContent,/已取消/);

 assert.equal(handle('明天假期节日'),true);
 const second=u.screen.querySelectorAll('.so-holiday').at(-1);
 assert.match(second.textContent,/12月9日 00:00 起 · 仅 1 天/);
 assert.match(second.textContent,/12月10日 00:00 自动恢复原策略/);
 await u.send('确认');
 assert.equal(calls.length,0);
 assert.deepEqual(records(u)['demo:holiday:P1'].holiday,{date:'2026-12-09',resumeDate:'2026-12-10',days:1,normalReserveKwh:56,reserveKwh:42});
 assert.match(second.textContent,/已预约（演示）/);
 u.context.SIMSTATE.time.utc=Date.parse('2026-12-09T00:00:00+08:00');
 await u.tick();
 assert.match(second.textContent,/执行时段内（演示）/);
 u.context.SIMSTATE.time.utc=Date.parse('2026-12-10T00:00:00+08:00');
 await u.tick();
 assert.match(second.textContent,/已结束（演示）/);
});

test('holiday approval cannot submit a previous conversation draft or stale dates',async()=>{
 const calls=[],u=ui(async c=>{calls.push(c);});
 const {handle}=u.context.StrategyDemo;
 u.context.SIMSTATE={time:{anchored:true,utc:Date.parse('2026-12-08T12:00:00+08:00')}};
 assert.equal(handle('明天工厂放假三天'),true);
 const old=u.screen.querySelector('.so-holiday').querySelector('.so-primary');
 u.context.convoId='another-chat';
 old.listeners.click();
 assert.equal(handle('明天工厂放假三天'),true);
 const current=u.screen.querySelectorAll('.so-holiday').at(-1).querySelector('.so-primary');
 u.context.SIMSTATE.time.utc+=86400000;
 current.listeners.click();
 assert.equal(calls.length,0);
 assert.match(u.screen.textContent,/预约日期已变化/);
});

test('a new holiday demonstration can immediately replace a previous reservation',async()=>{
 const u=ui(async()=>assert.fail('a local demonstration must not submit a command'));
 const {handle}=u.context.StrategyDemo;
 assert.equal(handle('明天工厂放假三天'),true);
 await u.click('发送确认');
 assert.equal(records(u)['demo:holiday:P1'].holiday.days,3);
 assert.equal(handle('明天假期节日'),true);
 await u.click('发送确认');
 assert.equal(records(u)['demo:holiday:P1'].holiday.days,1);
 assert.match(u.screen.querySelector('.so-holiday').textContent,/已替换（演示）/);
 await u.click('撤销预约');
 assert.equal(Object.keys(records(u)).length,0);
});

test('the confirmation button applies only the current backup draft, once',async()=>{
 const calls=[],u=ui(async c=>{calls.push(c);return {command:{id:c.id,status:'pending'}};});
 const {handle,handleConfirmation}=u.context.StrategyDemo;
 assert.equal(handle('明天10点到16点停电，给我多留备用电，重要负载2kW'),true);
 const olderButton=u.screen.querySelector('.so-backup-apply');
 assert.equal(handle('明天11点到15点停电，给我多留备用电，重要负载2kW'),true);
 olderButton.listeners.click();
 assert.equal(calls.length,0);
 assert.equal(handleConfirmation('电站收益怎么样'),false);
 assert.equal(handleConfirmation('OK'),false);
 const button=u.screen.querySelector('.so-backup-apply');
 assert.ok(button);
 button.listeners.click();
 button.listeners.click();
 assert.equal(calls.length,0);
 const {backup}=records(u)['demo:P1'];
 assert.deepEqual([backup.start,backup.end,backup.reserveKwh],[11,15,10]);
 await u.tick();
 const card=u.screen.querySelectorAll('.so-backup-card').at(-1);
 assert.equal(card.querySelector('.so-backup-status').textContent,'已下发（演示）');
 assert.equal(card.querySelector('.so-backup-apply'),undefined);
});

test('backup approval is limited to its conversation and invalid windows never create a draft',()=>{
 const calls=[],u=ui(async c=>{calls.push(c);});
 const {handle,handleConfirmation}=u.context.StrategyDemo;
 assert.equal(handle('明天10点到16点停电，给我多留备用电'),true);
 u.context.convoId='new';
 assert.equal(handleConfirmation('OK'),false);
 assert.equal(handle('明天10:30到16点停电，给我多留备用电'),true);
 assert.match(u.screen.textContent,/起止整点/);
 assert.equal(handleConfirmation('OK'),false);
 assert.equal(handle('明天11点到14点停电，给我多留备用电'),true);
 assert.equal(handleConfirmation('电站收益怎么样'),false);
 assert.equal(handleConfirmation('OK'),false);
 assert.equal(calls.length,0);
});

for(const publicDir of ['../public','../public/wechat'])test('card and text confirmations show the user message first and execute one task in '+publicDir,async()=>{
 const u=ui(async()=>assert.fail('confirmation should stay in demo mode'),publicDir);
 await u.send('我想电池寿命长一点，你帮我重新设置下充放电策略');
 u.input.value='还没发送的草稿';
 u.context.pendingImgs=['local-image'];
 u.context.ProductionStrategy={hasFile:()=>true,send:()=>assert.fail('card should not send a staged file')};
 const cardButton=u.screen.querySelector('.so-primary');
 await u.click('发送确认');
 assert.deepEqual(u.chat.children.slice(-2).map(row=>[row.className,row.textContent]),[
  ['msg user','确认'],['msg ai','收到，收益均衡偏好已生效（演示）。']]);
 assert.equal(u.input.value,'还没发送的草稿');
 assert.deepEqual(u.context.pendingImgs,['local-image']);
 const applied=records(u);
 assert.equal(records(u)['demo:P1'].params.mode,'balanced');
 await cardButton.listeners.click();
 assert.deepEqual(records(u),applied);
 assert.equal(u.chat.children.filter(row=>row.className==='msg user'&&row.textContent==='确认').length,1);
 u.context.pendingImgs=[];
 delete u.context.ProductionStrategy;
 await u.send('确认。');
 assert.equal(u.chat.children.at(-2).textContent,'确认。');
 assert.equal(u.chat.children.at(-1).textContent,'这份策略已经确认。');
 assert.deepEqual(records(u),applied);
 assert.equal(u.modelQuestions.length,0);

 await u.send('谷充峰放');
 const older=u.screen.querySelector('.so-arbitrage').querySelector('.so-primary');
 await u.send('明天工厂放假三天');
 await older.listeners.click();
 assert.deepEqual(records(u),applied);
 await u.send('确认');
 assert.equal(records(u)['demo:holiday:P1'].holiday.days,3);
 assert.deepEqual(u.chat.children.slice(-2).map(row=>row.textContent),['确认','收到，节假日模式已预约（演示）。']);
});

test('edited strategy parameters require a regenerated draft before text confirmation can execute',async()=>{
 const u=ui(async()=>assert.fail('confirmation should stay in demo mode'));
 await u.send('谷充峰放');
 u.screen.querySelector('.so-form').listeners.input();
 await u.send('确认');
 assert.match(u.chat.children.at(-1).textContent,/重新生成方案/);
 assert.deepEqual(records(u),{});
});

test('Excel strategy uses the same chat confirmation and supersedes the preceding draft',async()=>{
 const u=ui(async()=>assert.fail('confirmation should stay in demo mode'));
 await u.send('谷充峰放');
 const older=u.screen.querySelector('.so-arbitrage').querySelector('.so-primary');
 const plan={plantId:'P1',plantName:'测试站',min:20,max:80,daily:[{date:'2026-12-08',peak:30,load:250,charge:'00:00–02:00',chargeKwh:20,discharge:'17:00–20:00',dischargeKwh:18,finalSOC:50}]};
 u.renderProduction(plan);
 await older.listeners.click();
 assert.equal(u.store.get('xy-production-strategy:P1'),undefined);
 await u.click('发送确认');
 assert.deepEqual(JSON.parse(u.store.get('xy-production-strategy:P1')),plan);
 assert.deepEqual(u.chat.children.slice(-2).map(row=>row.textContent),['确认','收到，排产策略已生效（演示）。']);
 assert.equal(Object.keys(records(u)).length,0);
});
