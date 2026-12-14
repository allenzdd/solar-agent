import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=name=>fs.readFileSync(new URL('../public/js/'+name,import.meta.url),'utf8');
const modelSource=source('custom-skills-model.js'),uiSource=source('custom-skills.js');
const householdModel=source('household-skill-model.js'),householdUI=source('household-skill.js');
function model(){const c=vm.createContext({});vm.runInContext(modelSource,c);return c.CustomSkillModel;}
const fixture=[{id:'P1',name:'苏州仿真电站'},{id:'P3',name:'山东济宁光储电站'}];
const savedComparison=()=>new Map([['xy-installer-skills-v1',JSON.stringify([{...model().template(),id:'user-created-compare',name:'多电站横向对比'}])]]);
test('generic definitions retain only five editable settings and migrate previous prompts',()=>{
  const M=model(),s=M.normalize({...M.template(),author:'旧安装商',metrics:['yield'],gap:20,heat:70,instructions:'旧提示词',prompt:undefined,plants:['P1','P1'],days:90});
  assert.equal(s.prompt,'旧提示词');assert.equal(s.days,90);assert.equal(s.plants.length,1);assert.equal(M.validate(s).length,0);
  assert.deepEqual(Object.keys(s).sort(),['days','description','enabled','id','name','plants','prompt']);
  assert.equal(M.validate(M.normalize({})).length,2);
});

test('household drafts read owner times, targets and holiday dates across New Year',()=>{
  const H=ui().c.HouseholdSkillModel;
  const p=H.fromSentence('工作日晚上 7 点插枪，早上 6:30 前给车补 15 度电，家里留 30% 备用电。','weekday','2026-12-09');
  assert.equal(p.arrival,'19:00');assert.equal(p.deadline,'06:30');assert.equal(p.target,15);assert.equal(p.reserve,30);
  const h=H.fromSentence('长假 1 月 1 日到 5 日出门，车留在家并插着枪，4 日晚上 9 点前把车和家里电池都充满。','weekday','2026-12-09');
  assert.equal(h.scene,'holiday');assert.equal(h.from,'2027-01-01');assert.equal(h.to,'2027-01-05');assert.equal(h.prepare,'2027-01-04');
  assert.equal(h.deadline,'21:00');assert.equal(h.target,100);assert.equal(h.arrival,'');
});

test('household simulator respects both deadlines, power, reserve and the permission to use grid',()=>{
  const H=ui().c.HouseholdSkillModel,date='2026-12-09';
  const base=H.example('weekday',date),early=H.plan({...base,deadline:'04:30'},date),late=H.plan(base,date);
  assert.equal(early.carEnergy,20);assert.equal(late.carEnergy,20);
  assert.equal(early.storageGrid,0);
  assert.notEqual(H.periods(early.slots,'grid'),H.periods(late.slots,'grid'));
  assert.ok(early.slots.filter(s=>s.grid>0).every(s=>s.to<=270));
  assert.ok(early.slots.every(s=>s.grid+s.solar<=s.hours*base.charger+1e-9));
  const impossible=H.plan({...base,arrival:'06:00',deadline:'06:15',target:20},date);
  assert.equal(impossible.carEnergy,1.58);assert.ok(impossible.short>18);
  const weekend=H.plan(H.example('weekend',date),'2026-12-12');
  assert.equal(weekend.grid,0);assert.equal(weekend.storageGrid,0);assert.ok(weekend.solar>0);assert.ok(weekend.batteryEnd>=30);
  const lowStorage={cfg:{pvKwp:0,loadPeak:1,gridKw:1,batKwh:10,batKw:2},soc:10,socMin:10,socMax:95,tariff:{retail:0.6}};
  const limited=H.plan({...base,arrival:'00:05',deadline:'02:00',reserve:70},date,lowStorage);
  assert.equal(limited.grid,0);assert.ok(limited.storageGrid>0);assert.ok(limited.batteryEnd<70);
  const unavailable=H.plan(base,date,{});assert.match(unavailable.error,/缺少/);
});

test('household create, save, reload and run use named policies and a holiday calendar',async()=>{
  const u=ui();
  u.c.CustomSkills.open();u.click('＋ 创建 Skill');u.click('家庭光储充');
  u.inputFor('电车充好时间').value='04:30';
  u.click('预览配置');assert.match(u.app.querySelector('.hs-preview').textContent,/04:30 前预计达标/);
  u.submit();
  u.click('＋ 创建 Skill');u.click('家庭光储充');u.change('策略场景','weekend');u.submit();
  u.click('＋ 创建 Skill');u.click('家庭光储充');u.change('策略场景','holiday');
  for(const [label,value] of [['长假开始日期','2026-12-11'],['长假结束日期（含当天）','2026-12-13'],['归家准备日期','2026-12-12']])u.inputFor(label).value=value;
  u.submit();
  assert.equal(JSON.parse(u.store.get('xy-installer-skills-v1')).length,3);
  const reload=ui(u.store);reload.c.CustomSkills.open();
  reload.click('在对话中运行',reload.card('工作日光储充策略'));await tick();
  assert.match(reload.chat.textContent,/04:30 前预计达标/);assert.equal(reload.calls.length,0);
  reload.click('按日期预览');
  const date=reload.inputFor('仿真日期'),result=()=>reload.app.querySelector('.hs-calendar').textContent;
  date.value='2026-12-11';date.listeners.change();assert.match(result(),/暂停日常充电/);
  date.value='2026-12-12';date.listeners.change();assert.match(result(),/归家准备/);assert.match(result(),/归家目标 100%/);
  date.value='2026-12-14';date.listeners.change();assert.match(result(),/工作日光储充策略/);
  date.value='2026-12-19';date.listeners.change();assert.match(result(),/周末光储充策略/);
});

test('creating a household draft in chat leaves the choice and save in the owners hands',()=>{
  const u=ui();
  assert.equal(u.c.CustomSkills.handle('帮我创建工作日光储充策略，晚上 7 点插枪，早上 6:30 前补 15 度电。'),true);
  assert.equal(u.inputFor('电车最早插枪时间').value,'19:00');assert.equal(u.inputFor('电车充好时间').value,'06:30');
  assert.equal(u.store.has('xy-installer-skills-v1'),false);
  u.inputFor('用一句话描述你的安排').value='周末中午前把车充到 80%，光伏优先，家里至少留 30% 备用电。';
  u.click('生成策略草稿');assert.equal(u.inputFor('电车充好时间').value,'12:00');assert.equal(u.inputFor('电车最早插枪时间').value,'');
  u.click('预览配置');assert.match(u.app.querySelector('.sk-error').textContent,/插枪时间/);
  assert.equal(u.c.CustomSkills.handle('创建周末策略'),true);
  assert.equal(u.inputFor('策略场景').value,'weekend');
});
test('user prompt, period and selected scope reach model execution without fixed comparison rules',()=>{
  const M=model(),s=M.normalize({name:'巡检简报',description:'三句简报',prompt:'只输出三句话，不做横向对比。',plants:['P1'],days:30});
  const messages=M.messages(s,fixture,'运行技能：巡检简报'),text=messages[0].content;
  assert.ok(text.includes(s.prompt));assert.ok(text.includes('最近 30 天'));assert.ok(text.includes('苏州仿真电站'));assert.equal(text.includes('山东济宁光储电站'),false);
  assert.equal(text.includes('低于本组中位数'),false);assert.equal(text.includes('70℃'),false);
});

function ui(store=new Map(),request,modelChat){
  const doc={activeElement:null,listeners:{},addEventListener(k,fn){this.listeners[k]=fn;}};
  class Node{
    constructor(tag='div'){this.tagName=tag;this.className='';this.children=[];this.listeners={};this.attrs={};this.style={};this.value='';this.hidden=false;this._text='';this.classList={add(){}};}
    set textContent(v){this._text=String(v);this.children=[];}
    get textContent(){return this._text+this.children.map(n=>n.textContent).join('');}
    get selectedOptions(){return this.children.filter(n=>n.value===this.value);}
    append(...nodes){for(const n of nodes){n.parentElement=this;this.children.push(n);}}
    prepend(n){n.parentElement=this;this.children.unshift(n);}
    replaceChildren(...nodes){this._text='';this.children=[];this.append(...nodes);}
    insertBefore(n,b){n.parentElement=this;this.children.splice(this.children.indexOf(b),0,n);}
    setAttribute(k,v){this.attrs[k]=v;}
    addEventListener(k,fn){this.listeners[k]=fn;}
    matches(sel){return sel.startsWith('.')?this.className.split(' ').includes(sel.slice(1)):this.tagName===sel;}
    querySelectorAll(sel){const selectors=sel.split(',');return this.descendants().filter(n=>selectors.some(s=>n.matches(s)));}
    descendants(){return this.children.flatMap(n=>[n,...n.descendants()]);}
    querySelector(sel){return this.querySelectorAll(sel)[0];}
    contains(n){return n===this||this.descendants().includes(n);}
    focus(){doc.activeElement=this;}
    click(){this.listeners.click?.({preventDefault(){}});}
    remove(){this.parentElement.children=this.parentElement.children.filter(n=>n!==this);}
  }
  const app=new Node(),top=new Node(),newButton=new Node('button'),chat=new Node(),input=new Node('input'),intro=new Node(),bottom=new Node(),home=new Node(),refresh=new Node();top.className='xy-top';bottom.className='xy-bottom';refresh.className='xy-refresh';newButton.className='xy-new-chat';top.append(newButton);intro.append(home,refresh);bottom.append(input);app.append(top,intro,chat,bottom);
  const nodes={xiaoyuan:app,'xy-chat':chat,'xy-input':input,'xy-intro':intro,'xy-sugs':home};
  doc.createElement=tag=>new Node(tag);doc.getElementById=id=>nodes[id]||app.descendants().find(n=>n.id===id);doc.querySelector=sel=>app.querySelector(sel);
  const notes=[],history=[],calls=[],c=vm.createContext({document:doc,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},performance,AbortSignal,AbortController,DOMException,convoId:'chat-1',convo:{history},generating:false,abortCtl:null,pendingImgs:[],toast:t=>notes.push(t),openXY(){},showAnswerTime(row){row.timed=true;},renderChatMarkdown(node,text){node.textContent=text;},addMsg(role,text){const row=new Node(),bubble=new Node();bubble.className='bubble';bubble.textContent=text;row.append(bubble);chat.append(row);return row;}});
  vm.runInContext(householdModel,c);vm.runInContext(householdUI,c);vm.runInContext(modelSource,c);c.PLANTS=fixture;
  const session=new Map();c.window={addEventListener(){}};c.sessionStorage={getItem:k=>session.get(k)??null,setItem:(k,v)=>session.set(k,v)};c.stations=fixture;c.xyScope='all';
  c.WorkspaceClient={request:request||(()=>Promise.resolve({snapshot:{plants:fixture}}))};
  c.location={protocol:'https:',hostname:'localhost',hash:'',pathname:'/app/',search:''};
  vm.runInContext(source('shelly-skill.js'),c);
  c.SolarApi={chat:async options=>{calls.push(options);if(modelChat)return modelChat(options);const answer=options.messages[0].content.includes('只输出四个字')?'运行正常':'这是自定义技能的结果';options.onDelta(answer);return answer;}};
  c.setGenerating=value=>{c.generating=value;};c.askAI=q=>{assert.equal(c.CustomSkills.handle(q),true);};vm.runInContext(uiSource,c);
  const visible=node=>!node.hidden&&(!node.parentElement||visible(node.parentElement));
  const click=(text,root=app)=>{const b=root.querySelectorAll('button').find(n=>visible(n)&&n.textContent===text);assert.ok(b,`button ${text}`);b.click();return b;};
  const inputFor=text=>app.querySelectorAll('label').find(n=>visible(n)&&n.children[0]?.textContent===text)?.children[1];
  const form=()=>app.querySelectorAll('form').find(visible);
  const submit=()=>form().listeners.submit({preventDefault(){}});
  const change=(label,value)=>{const input=inputFor(label);input.value=value;input.listeners.change();};
  const card=name=>app.querySelectorAll('.sk-library-card').find(n=>n.textContent.includes(name));
  return {c,app,top,doc,chat,input,store,history,notes,calls,click,inputFor,card,form,submit,change};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('Shelly draft saves a household scope and confirms one selected device before adding it',async()=>{
  const u=ui();
  assert.equal(u.c.CustomSkills.handle('创建一个「添加 Shelly 设备」的 Skill'),true);
  assert.equal(u.store.has('xy-installer-skills-v1'),false);
  assert.equal(u.app.querySelector('.sk-layer'),undefined);
  assert.equal(u.inputFor('Skill 名称').value,'添加智能家居设备');
  assert.equal(u.inputFor('家庭电站').value,'shelly-demo');
  u.click('预览配置');assert.match(u.form().textContent,/可试用烘干机和热泵模拟设备.*家庭演示电站.*确认添加/);
  u.submit();u.click('查找设备');await tick();
  assert.match(u.chat.textContent,/模拟设备.*找到 2 个待添加通道/);
  assert.equal(u.store.has('solar-shelly-demo-devices-v1'),false);
  const channel=u.inputFor('设备通道');
  channel.value='demo-dryer:0';channel.listeners.change();
  u.chat.querySelector('form').listeners.submit({preventDefault(){}});await tick();
  assert.match(u.chat.textContent,/已添加「烘干机」/);
  const reload=ui(u.store);
  assert.equal(reload.c.CustomSkills.handle('帮我把新装的热泵加进光伏 App。'),true);
  await tick();
  assert.match(reload.chat.textContent,/找到 1 个待添加通道/);
  assert.equal(reload.inputFor('家电类型').value,'热泵');
  assert.equal(reload.calls.length,0);
  u.click('查看设备');await tick();
  assert.match(u.chat.textContent,/烘干机.*最新功率 5 W/);
  assert.equal(u.app.querySelector('.sk-layer'),undefined);
});
test('a dryer query opens the smart home chat card with Shelly selected and a usable station default',async()=>{
  const u=ui(new Map(),()=>Promise.reject(new Error('暂时离线')));
  u.c.PLANTS=[];
  assert.equal(u.c.CustomSkills.handle('帮我把新装的烘干机的 Shelly 设备加到家庭设备里。'),true);
  await tick();
  const house=u.inputFor('家庭电站');
  assert.equal(u.app.querySelector('.sk-layer'),undefined);
  assert.equal(u.chat.querySelector('h3').textContent,'智能家居设备');
  const provider=u.inputFor('设备类型');
  assert.equal(provider.value,'shelly');
  assert.deepEqual(provider.children.map(option=>option.textContent),['Shelly 设备']);
  assert.equal(u.inputFor('Skill 名称').value,'添加智能家居设备（烘干机）');
  assert.deepEqual(house.children.map(option=>option.value),['shelly-demo']);
  assert.equal(house.value,'shelly-demo');
  u.submit();u.click('查找设备');await tick();
  assert.equal(u.inputFor('设备通道').value,'demo-dryer:0');
  assert.deepEqual(u.inputFor('设备通道').children.map(item=>item.value),['demo-dryer:0']);
  assert.equal(u.inputFor('设备类型').value,'shelly');
  assert.equal(u.inputFor('家电类型').value,'烘干机');
  assert.ok(u.chat.querySelectorAll('button').some(button=>button.textContent==='添加到家庭设备'));
});
test('a saved Shelly device name prefills the confirmation and can be changed before adding',async()=>{
  const u=ui();
  u.c.CustomSkills.open();u.click('＋ 创建 Skill');u.click('家居设备');
  u.inputFor('设备名称（选填）').value='  地下室烘干机  ';
  u.click('预览配置');assert.match(u.form().textContent,/设备名称 · 地下室烘干机/);
  u.submit();
  const [saved]=JSON.parse(u.store.get('xy-installer-skills-v1'));
  assert.equal(saved.name,'添加智能家居设备');
  assert.equal(saved.deviceName,'地下室烘干机');
  assert.equal(u.store.has('solar-shelly-demo-devices-v1'),false);

  const reload=ui(u.store);
  reload.c.CustomSkills.open();reload.click('编辑',reload.card(saved.name));
  assert.equal(reload.inputFor('设备名称（选填）').value,'地下室烘干机');
  reload.click('‹ 返回');reload.click('在对话中运行',reload.card(saved.name));await tick();
  reload.change('设备通道','demo-dryer:0');
  const displayName=reload.inputFor('显示名称');
  assert.equal(displayName.value,'地下室烘干机');
  displayName.value='洗衣房烘干机';
  reload.change('家电类型','烘干机');
  assert.equal(displayName.value,'洗衣房烘干机');
  assert.equal(reload.store.has('solar-shelly-demo-devices-v1'),false);
  reload.submit();await tick();
  assert.equal(JSON.parse(reload.store.get('solar-shelly-demo-devices-v1'))[0].name,'洗衣房烘干机');
});
test('running a dryer Skill again lists the registered dryer without offering the remaining heat pump',async()=>{
  const added=[{id:'demo-dryer:0',type:'烘干机',name:'地下室烘干机'}];
  const store=new Map([
    ['xy-installer-skills-v1',JSON.stringify([{id:'dryer-skill',name:'添加烘干机 Shelly 设备',plants:['shelly-demo'],shelly:true}])],
    ['solar-shelly-demo-devices-v1',JSON.stringify(added)]
  ]);
  const u=ui(store);
  assert.equal(u.c.CustomSkills.handle('运行技能：添加烘干机 Shelly 设备'),true);
  await tick();
  assert.match(u.chat.textContent,/家庭设备里已有烘干机.*地下室烘干机/);
  assert.doesNotMatch(u.chat.textContent,/热泵|确认添加|添加到家庭设备/);
  assert.equal(u.chat.querySelector('form'),undefined);
  u.click('查看设备');await tick();
  assert.match(u.chat.textContent,/地下室烘干机.*最新功率 5 W/);
  assert.deepEqual(JSON.parse(store.get('solar-shelly-demo-devices-v1')),added);
});
test('Shelly proposes an appliance name only when the request identifies one type and allows an override',()=>{
  const u=ui();
  assert.equal(u.c.CustomSkills.handle('创建一个添加热泵 Shelly 设备的 Skill'),true);
  assert.equal(u.inputFor('Skill 名称').value,'添加智能家居设备（热泵）');
  u.inputFor('Skill 名称').value='地下室热泵接入';
  u.submit();
  assert.equal(JSON.parse(u.store.get('xy-installer-skills-v1'))[0].name,'地下室热泵接入');
  u.c.CustomSkills.handle('创建一个添加烘干机和洗碗机 Shelly 设备的 Skill');
  assert.equal(u.inputFor('Skill 名称').value,'添加智能家居设备');
});
test('Shelly creation starts from the linked household and keeps a user selection after refresh',async()=>{
  const store=new Map([['solar-shelly-access-v1',JSON.stringify({P1:'linked'})]]);
  let complete;
  const u=ui(store,()=>new Promise(resolve=>{complete=resolve;}));
  u.c.CustomSkills.open();u.click('＋ 创建 Skill');u.click('家居设备');
  assert.equal(u.app.querySelector('.sk-layer').hidden,false);
  assert.equal(u.inputFor('家庭电站').value,'P1');
  u.inputFor('家庭电站').value='P3';
  complete({snapshot:{plants:fixture}});
  await tick();
  assert.equal(u.inputFor('家庭电站').value,'P3');
});
test('a general Skill only requires a task and preserves drafts when switching types',async()=>{
  const u=ui();u.c.CustomSkills.open();u.click('＋ 创建 Skill');
  const form=u.form();
  const fields=form.querySelectorAll('.sk-field').map(n=>n.children[0].textContent);
  assert.deepEqual(fields,['描述任务','Skill 名称']);
  assert.equal(u.inputFor('描述任务').value,'');
  assert.doesNotMatch(form.textContent,/添加上下文/);
  u.inputFor('Skill 名称').value='运行快答';u.inputFor('描述任务').value='只输出四个字：运行正常';
  u.click('家庭光储充');u.change('策略场景','weekend');u.inputFor('家用储能至少留电（%）').value='47';
  u.click('家居设备');u.click('通用 Skill');assert.equal(u.form(),form);
  assert.equal(u.inputFor('描述任务').value,'只输出四个字：运行正常');
  u.click('家庭光储充');assert.equal(u.inputFor('策略场景').value,'weekend');assert.equal(u.inputFor('家用储能至少留电（%）').value,'47');
  u.click('通用 Skill');u.click('预览配置');assert.match(form.textContent,/运行快答只输出四个字：运行正常/);
  u.submit();const saved=JSON.parse(u.store.get('xy-installer-skills-v1'));
  assert.equal(saved.length,1);assert.equal(saved[0].general,true);assert.equal(saved[0].prompt,'只输出四个字：运行正常');
  u.click('在对话中运行',u.card('运行快答'));await tick();assert.ok(u.chat.textContent.includes('运行正常'));assert.equal(u.calls.length,1);assert.equal(u.c.generating,false);assert.equal(u.chat.textContent.includes('单位装机发电量'),false);
  assert.doesNotMatch(u.calls[0].messages[0].content,/统计周期：最近 7 天/);
  assert.doesNotMatch(u.chat.textContent,/近 7 天/);
  const reloaded=ui(u.store);reloaded.c.CustomSkills.handle('运行技能：运行快答');await tick();assert.ok(reloaded.chat.textContent.includes('运行正常'));
});
test('edited prompt controls subsequent execution, disabled skills do not run, delete persists',async()=>{
  const u=ui(savedComparison());u.c.CustomSkills.open();u.click('编辑',u.card('多电站横向对比'));u.inputFor('详细提示词').value='只输出四个字：运行正常';u.app.querySelector('form').listeners.submit({preventDefault(){}});
  u.click('在对话中运行',u.card('多电站横向对比'));await tick();assert.ok(u.chat.textContent.includes('运行正常'));
  u.c.CustomSkills.open();u.click('停用',u.card('多电站横向对比'));const count=u.calls.length;u.c.CustomSkills.handle('运行技能：多电站横向对比');await tick();assert.equal(u.calls.length,count);assert.ok(u.chat.textContent.includes('尚未启用'));
  assert.equal(u.c.CustomSkills.handle('今天苏州发了多少电'),false);u.click('删除',u.card('多电站横向对比'));assert.equal(JSON.parse(u.store.get('xy-installer-skills-v1')).length,0);
});
test('old saved installer skills open with migrated prompt and no obsolete settings',()=>{
  const store=new Map([['xy-installer-skills-v1',JSON.stringify([{id:'old',name:'旧技能',instructions:'整理巡检建议',author:'安装商',days:7,metrics:['yield'],plants:[],enabled:true}])]]),u=ui(store);
  u.c.CustomSkills.open();u.click('编辑',u.card('旧技能'));assert.equal(u.inputFor('详细提示词').value,'整理巡检建议');assert.equal(u.inputFor('创建安装商'),undefined);assert.equal(u.app.querySelectorAll('input').some(i=>i.type==='number'),false);
});
test('new conversation prevents late model insertion and stop cancels data loading',async()=>{
  let resolve;const u=ui(savedComparison(),undefined,()=>new Promise(r=>{resolve=r;}));u.c.CustomSkills.handle('运行技能：多电站横向对比');await tick();u.c.convoId='chat-2';u.c.generating=false;resolve('不应插入');await tick();assert.equal(u.chat.textContent.includes('不应插入'),false);assert.equal(u.history.length,0);
  const v=ui(savedComparison(),(_,options)=>new Promise((yes,no)=>options.signal.addEventListener('abort',()=>no(new Error('aborted')))));v.c.CustomSkills.handle('运行技能：多电站横向对比');v.c.abortCtl.abort();await tick();assert.equal(v.c.generating,false);assert.equal(v.calls.length,0);assert.ok(v.chat.textContent.includes('已停止技能'));
});
test('secondary menu hosts memory, strategies and subscriptions with working callbacks',()=>{
  const u=ui(),opened=[];u.c.SimpleDesign={open:()=>opened.push('design')};u.c.OwnerMemory={open:()=>opened.push('memory')};u.c.StrategyDemo={open:()=>opened.push('strategy'),manageApplied:()=>opened.push('issued')};u.c.SubscriptionDemo={open:()=>opened.push('subscription')};vm.runInContext(source('xiaoyuan-menu.js'),u.c);
  const trigger=u.top.querySelector('.xy-more-trigger'),menu=u.app.querySelector('.xy-more-menu');assert.equal(menu.hidden,true);assert.equal(u.top.querySelectorAll('.sk-header-entry').length,0);
  for(let i=0;i<5;i++){trigger.click();assert.equal(menu.hidden,false);menu.querySelectorAll('button')[i].click();assert.equal(menu.hidden,true);}
  assert.deepEqual(opened,['design','memory','strategy','issued','subscription']);trigger.click();u.app.listeners.keydown({key:'Escape',preventDefault(){}});assert.equal(menu.hidden,true);assert.equal(u.doc.activeElement,trigger);
  for(const file of ['owner-memory.js','strategies.js','subscriptions.js'])assert.equal(source(file).includes('before(shortcut)'),false);
});
test('My Skill capsule sits beside questions, shows every skill and runs enabled items',async()=>{
  const list=Array.from({length:8},(_,i)=>({id:'test-'+i,name:'自定义技能 '+i,prompt:'输出简报',description:'我的任务',days:7,plants:[],enabled:i!==7}));
  const u=ui(new Map([['xy-installer-skills-v1',JSON.stringify(list)]]));vm.runInContext(source('owner-memory.js'),u.c);
  const toggle=()=>u.doc.getElementById('sk-shortcut-toggle'),panel=()=>u.doc.getElementById('sk-shortcut-panel'),guess=()=>u.app.querySelectorAll('button').find(b=>b.attrs['aria-controls']==='om-recommendations');
  assert.equal(toggle().parentElement,guess().parentElement);assert.equal(toggle().attrs['aria-expanded'],'false');assert.equal(panel().hidden,true);
  guess().click();assert.equal(guess().attrs['aria-expanded'],'true');toggle().click();assert.equal(guess().attrs['aria-expanded'],'false');assert.equal(panel().hidden,false);
  assert.equal(panel().querySelectorAll('.sk-shortcut-item').length,8);assert.ok(panel().textContent.includes('自定义技能 7'));
  panel().querySelectorAll('.sk-shortcut-item')[7].click();assert.equal(u.calls.length,0);assert.equal(panel().hidden,false);
  u.input.value='尚未发送的草稿';panel().querySelectorAll('.sk-shortcut-item')[0].click();assert.equal(u.calls.length,0);assert.equal(u.input.value,'尚未发送的草稿');assert.equal(panel().hidden,false);
  u.input.value='';panel().querySelectorAll('.sk-shortcut-item')[0].click();await tick();assert.equal(u.calls.length,1);assert.equal(panel().hidden,true);assert.ok(u.chat.textContent.includes('自定义技能 0'));
  toggle().click();guess().click();assert.equal(panel().hidden,true);assert.equal(guess().attrs['aria-expanded'],'true');
});
test('capsule synchronizes create, rename and delete; empty state provides creation',()=>{
  const u=ui(new Map([['xy-installer-skills-v1','[]']]));vm.runInContext(source('owner-memory.js'),u.c);
  const panel=()=>u.doc.getElementById('sk-shortcut-panel');u.doc.getElementById('sk-shortcut-toggle').click();assert.ok(panel().textContent.includes('还没有创建技能'));
  u.click('＋ 创建 Skill',panel());
  const originalFields=u.app.querySelector('form').querySelectorAll('.sk-field').map(n=>n.children[0].textContent);
  u.inputFor('Skill 名称').value='我的新任务';u.inputFor('描述任务').value='写三条巡检建议';u.submit();
  assert.equal(u.app.querySelector('.sk-layer').hidden,true);
  assert.equal(panel().hidden,false);
  assert.equal(u.doc.activeElement,u.doc.getElementById('sk-shortcut-toggle'));
  assert.equal(panel().querySelectorAll('.sk-shortcut-item').length,1);assert.ok(panel().textContent.includes('我的新任务'));
  u.click('＋ 创建 Skill',panel());
  assert.deepEqual(u.app.querySelector('form').querySelectorAll('.sk-field').map(n=>n.children[0].textContent),originalFields);
  u.click('‹ 返回',u.app.querySelector('.sk-layer'));
  assert.equal(u.app.querySelector('.sk-layer').hidden,true);
  assert.equal(panel().querySelectorAll('.sk-shortcut-item').length,1);
  u.click('管理技能',panel());
  u.click('编辑',u.card('我的新任务'));u.inputFor('Skill 名称').value='改名后的任务';u.submit();assert.ok(panel().textContent.includes('改名后的任务'));assert.equal(panel().textContent.includes('我的新任务'),false);
  u.click('删除',u.card('改名后的任务'));assert.equal(panel().querySelectorAll('.sk-shortcut-item').length,0);assert.ok(panel().textContent.includes('还没有创建技能'));
  u.c.OwnerMemory.newSession();assert.equal(panel().hidden,true);
});
test('a task only becomes a persistent Skill on explicit creation and can be deleted',()=>{
  const u=ui();vm.runInContext(source('owner-memory.js'),u.c);u.c.CustomSkills.open();
  assert.equal(u.app.querySelectorAll('.sk-library-card').length,0);assert.equal(u.doc.getElementById('sk-shortcut-panel').querySelectorAll('.sk-shortcut-item').length,0);
  u.click('＋ 创建 Skill');u.inputFor('描述任务').value='帮我整理巡检记录，按优先级给出处理建议。';
  u.click('预览配置');assert.equal(u.store.has('xy-installer-skills-v1'),false);u.submit();
  const saved=JSON.parse(u.store.get('xy-installer-skills-v1'));
  assert.equal(saved.length,1);assert.notEqual(saved[0].id,'installer-compare');
  assert.equal(saved[0].name,'整理巡检记录');assert.equal(saved[0].plants.length,0);
  assert.ok(u.doc.getElementById('sk-shortcut-panel').textContent.includes('整理巡检记录'));
  const reload=ui(u.store);reload.c.CustomSkills.open();assert.equal(reload.app.querySelectorAll('.sk-library-card').length,1);reload.click('删除',reload.card('整理巡检记录'));
  const afterDelete=ui(u.store);afterDelete.c.CustomSkills.open();assert.equal(afterDelete.app.querySelectorAll('.sk-library-card').length,0);
});
test('legacy preinstalled comparison is removed while actual user skills survive',()=>{
  const stored=[{...model().template(),id:'installer-compare',name:'多电站横向对比'},{...model().template(),id:'user-created',name:'我创建的技能'}];
  const u=ui(new Map([['xy-installer-skills-v1',JSON.stringify(stored)]]));u.c.CustomSkills.open();assert.equal(u.app.querySelectorAll('.sk-library-card').length,1);assert.ok(u.card('我创建的技能'));assert.equal(u.card('多电站横向对比'),undefined);
});
test('a chat request prefills the task and blank descriptions require user input',()=>{
  const u=ui();assert.equal(u.c.CustomSkills.handle('帮我创建一个横向对比电站Skill'),true);
  const task=u.inputFor('描述任务');
  assert.equal(task.value,'横向对比电站');
  task.value='  ';u.submit();assert.equal(u.store.has('xy-installer-skills-v1'),false);
  assert.equal(u.doc.activeElement,task);assert.match(u.form().textContent,/请描述这个 Skill 要完成的任务/);
  task.value='为本周工单整理摘要。';u.submit();
  const s=JSON.parse(u.store.get('xy-installer-skills-v1'))[0];
  assert.equal(s.name,'为本周工单整理摘要');assert.equal(s.prompt,'为本周工单整理摘要。');
});
