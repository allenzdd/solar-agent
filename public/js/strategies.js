(function(global){
 'use strict';
 const M=global.StrategyDemoModel,KEY='solar-strategy-demo-v1',screen=document.querySelector('.screen');if(!M||!screen)return;
 let state={applied:{},previous:{},snoozeUntil:0},focus=null;const cards=new Map();
 try{const s=JSON.parse(localStorage.getItem(KEY)||'null');if(s?.applied&&s?.previous)state={...state,...s};}catch{}
 state.applied=Object.fromEntries(Object.entries(state.applied).filter(([,p])=>p.commandId));
 const submitting=new Set();let polling=false;
 const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
 const btn=(text,fn,cls='')=>{const b=el('button',cls,text);b.type='button';b.addEventListener('click',fn);return b;};
 const id=()=>global.crypto?.randomUUID?.()||'plan-'+Date.now()+'-'+Math.random().toString(36).slice(2);
 const n=(value,d=1)=>Number(value).toLocaleString('zh-CN',{maximumFractionDigits:d});
 function title(p){const d=M.presets[p.mode],w=M.weights(p.weights),b=M.weights(d);return ['income','life','reserve'].every(k=>Math.abs(w[k]-b[k])<.001)?d.name:'自定义多目标权衡策略';}
 const modeIcon={backup:'♧',life:'♧',profit:'▥',arbitrage:'ϟ'};
 function plants(){try{if(PLANTS.length)return PLANTS.map(p=>({id:p.id,name:p.name,city:p.city,batKwh:p.cfg?.batKwh||p.batKw*p.batHours,batKw:p.batKw,pvKwp:p.cfg?.pvKwp,loadPeak:p.cfg?.loadPeak}));}catch{}return [{id:'demo',name:'演示电站',batKwh:215,batKw:100,pvKwp:120,loadPeak:70}];}
 const plant=id=>plants().find(p=>p.id===id)||plants()[0];
 function target(q){const exact=plants().find(p=>q.includes('「'+p.name+'」'));if(exact)return exact;const matches=plants().filter(p=>q.includes(p.name)||(p.city&&q.includes(p.city.replace(/市$/,''))));if(matches.length)return matches[0];try{const p=plants().find(p=>p.name===xyScope);if(p)return p;}catch{}return plants()[0];}
 function persist(next){try{localStorage.setItem(KEY,JSON.stringify(next));state=next;refresh();return true;}catch{toast('本浏览器暂时无法保存演示策略');return false;}}
 function chat(){openXY();document.getElementById('xy-intro').classList.add('hide');document.getElementById('xy-chat').classList.add('on');}
 const layer=el('section','so-layer');layer.hidden=true;layer.setAttribute('role','dialog');layer.setAttribute('aria-modal','true');screen.append(layer);
 function close(){layer.hidden=true;if(focus?.isConnected)focus.focus();}
 function show(title,build,sheet=false){focus=document.activeElement;layer.className='so-layer'+(sheet?' so-sheet':'');layer.hidden=false;layer.replaceChildren();layer.setAttribute('aria-label',title);const panel=el('div','so-panel'),head=el('header','so-layer-head'),body=el('div','so-layer-body');head.append(el('h2','',title),btn('✕',close,'so-close'));panel.append(head,body);layer.append(panel);build(body);head.querySelector('button').focus();}
 layer.addEventListener('click',e=>{if(e.target===layer)close();});layer.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();}if(e.key==='Tab'){const a=[...layer.querySelectorAll('button,input,select,a[href]')].filter(x=>!x.disabled&&x.getClientRects().length),first=a[0],last=a.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}});
 function chart(plan){
  const r=plan.result,p=plan.params,mode=p.mode,box=el('div','so-chart'),svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  box.append(el('strong','',mode==='backup'?'明日备电计划（演示）':mode==='life'?'明日充放电计划（演示）':'明日收益运行计划（演示）'));
  const legend=el('small','so-legend',mode==='life'?'● 光伏功率(右轴kW)　● SOC(左轴%)':mode==='backup'?'● 电池SOC(%)　▪ 停电时段':'● 电价(右轴元/kWh)　● SOC(左轴%)');box.append(legend);
  const x=h=>25+h/24*260,y=v=>126-v/100*85,line=points=>points.map(v=>x(v.hour)+','+y(v.value)).join(' ');
  let markup=[0,50,100].map(v=>'<line x1="25" x2="285" y1="'+y(v)+'" y2="'+y(v)+'" stroke="var(--chart-grid)"/><text x="0" y="'+(y(v)+3)+'" font-size="9" fill="var(--chart-axis)">'+v+'%</text>').join('');
  if(mode==='backup')markup+='<rect x="'+x(p.start)+'" y="33" width="'+(x(p.end)-x(p.start))+'" height="93" fill="var(--strategy-outage-bg)"/><text x="'+x(p.start)+'" y="25" font-size="9" fill="var(--amber)">停电 '+p.start+':00–'+p.end+':00</text>';
  else markup+='<rect x="25" y="'+y(p.max)+'" width="260" height="'+(y(p.min)-y(p.max))+'" fill="var(--strategy-soc-bg)"/><text x="28" y="'+(y(p.max)-4)+'" font-size="9" fill="var(--chart-soc)">SOC '+p.min+'%–'+p.max+'%</text>';
  if(mode==='life'){const max=Math.max(1,...r.rows.map(v=>v.pv));markup+='<polyline fill="none" stroke="var(--chart-solar)" stroke-width="1.8" points="'+line(r.rows.map(v=>({hour:v.hour+.5,value:v.pv/max*100})))+'"/><text x="185" y="18" font-size="9" fill="var(--chart-solar)">光伏峰值 '+n(max)+' kW</text>';}
  if(mode==='profit'||mode==='arbitrage'){const max=Math.max(.1,p.highPrice);const points=r.rows.flatMap(v=>[{hour:v.hour,value:v.price/max*100},{hour:v.hour+1,value:v.price/max*100}]);markup+='<polyline fill="none" stroke="var(--chart-tariff)" stroke-width="1.8" points="'+line(points)+'"/><text x="180" y="18" font-size="9" fill="var(--chart-tariff)">峰价 '+p.highPrice+' 元/kWh</text>';}
  if(mode!=='backup'){const scale=mode==='life'?Math.max(1,...r.rows.map(v=>v.pv)):Math.max(.1,p.highPrice);markup+=[0,50,100].map(v=>'<text x="289" y="'+(y(v)+3)+'" font-size="8" fill="var(--chart-axis)">'+n(scale*v/100,mode==='life'?0:2)+'</text>').join('');}
  markup+='<polyline fill="none" stroke="'+(mode==='backup'?'var(--chart-blue)':'var(--chart-soc)')+'" stroke-width="2.3" points="'+line(r.soc)+'"/>'+[0,6,12,18,24].map(h=>'<text x="'+(x(h)-11)+'" y="145" font-size="9" fill="var(--chart-axis)">'+String(h).padStart(2,'0')+':00</text>').join('');
  svg.setAttribute('viewBox','0 0 320 153');svg.setAttribute('role','img');svg.setAttribute('aria-label','储能策略演示曲线；SOC保持在'+p.min+'%到'+p.max+'%之间，非真实预测');svg.innerHTML=markup;box.append(svg);return box;
 }
 function metric(label,value,note){const e=el('div','so-metric');e.append(el('small','',label),el('b','',value),el('span','',note));return e;}
 function assumptions(plan){const p=plan.params,r=plan.result;const d=el('details','so-assumptions');d.append(el('summary','','测算假设与时段明细'));d.append(el('p','',`演示容量：${n(r.cap)} kWh / ${n(r.powerLimit)} kW；初始SOC ${p.initialSOC}%。谷价${p.lowPrice}、平价${p.normalPrice}、峰价${p.highPrice}元/kWh，上网价${p.exportPrice}元/kWh。末时段电量差按谷价校正，避免把初始电量耗用当作额外收益。`));d.append(el('p','','低谷：00:00–06:00、22:00–24:00；高峰：17:00–21:00；其他为平段。以'+r.candidateCount+'组候选强度做加权比较，属于演示规划，不代表全局最优或真实寿命预测。'));d.append(el('p','',p.mode==='backup'?r.assumptions[2]:r.assumptions[0]));
  const table=el('table','so-table'),head=el('tr');for(const name of ['时段','动作','SOC'])head.append(el('th','',name));table.append(head);for(const [a,b]of [[0,6],[6,10],[10,16],[16,17],[17,21],[21,24]]){const rows=r.rows.slice(a,b),charge=rows.reduce((s,v)=>s+v.charge,0),dis=rows.reduce((s,v)=>s+v.discharge,0),tr=el('tr');tr.append(el('td','',a+':00–'+b+':00'),el('td','',charge>dis?'充电 '+n(charge)+' kWh':dis>.1?'放电 '+n(dis)+' kWh':'待机 / 光伏供电'),el('td','',n(rows.at(-1).soc)+'%'));table.append(tr);}d.append(table);return d;
 }
 function controls(plan,card,apply){const p=plan.params,details=el('details','so-controls');details.append(el('summary','','调节目标、SOC与演示电价'));const form=el('form','so-form');
  const field=(label,type,name,value,min,max)=>{const l=el('label'),t=el('span','',label),i=el('input');i.type=type;i.name=name;i.value=value;if(min!==undefined)i.min=min;if(max!==undefined)i.max=max;if(type==='number')i.step=name.includes('Price')?'.01':'1';l.append(t,i);form.append(l);return i;};
  const scope=el('label'),select=el('select');select.name='plant';for(const st of plants()){const o=el('option','',st.name);o.value=st.id;select.append(o);}select.value=plan.plant.id;scope.append(el('span','','目标电站'),select);form.append(scope);
  field('SOC下限(%)','number','min',p.min,0,99);field('SOC上限(%)','number','max',p.max,1,100);field('演示初始SOC(%)','number','initialSOC',p.initialSOC,0,100);
  if(p.mode==='backup'){field('停电开始(时)','number','start',p.start,0,23);field('停电结束(时)','number','end',p.end,1,24);field('停电前备用SOC(%)','number','reserveSOC',p.reserveSOC,0,100);field('重要负载(kW)','number','criticalKw',p.criticalKw,.1,100000);}
  for(const [key,name]of [['income','收益权重'],['life','寿命权重'],['reserve','备电权重']]){const i=field(name,'range',key,p.weights[key],0,100),v=el('output','',p.weights[key]);i.after(v);i.addEventListener('input',()=>v.textContent=i.value);}
  field('演示谷价(元/kWh)','number','lowPrice',p.lowPrice,0,10);field('演示平价(元/kWh)','number','normalPrice',p.normalPrice,0,10);field('演示峰价(元/kWh)','number','highPrice',p.highPrice,0,10);
  const error=el('p','so-error');error.setAttribute('role','status');form.append(error,el('small','so-note','权重自动归一化。参数修改后须重新生成，再确认下达指令。'));
  form.addEventListener('input',()=>{apply.disabled=true;error.textContent='参数已修改，请重新生成方案。';});
  const generate=el('button','so-primary','重新生成方案');generate.type='submit';form.append(generate);form.noValidate=true;
  form.addEventListener('submit',e=>{e.preventDefault();const next={...p,weights:{...p.weights}};for(const key of ['min','max','initialSOC','start','end','reserveSOC','criticalKw','lowPrice','normalPrice','highPrice'])if(form.elements.namedItem(key))next[key]=Number(form.elements.namedItem(key).value);for(const key of ['income','life','reserve'])next.weights[key]=Number(form.elements.namedItem(key).value);const st=plant(select.value),result=M.solve(next,st);if(result.errors.length){error.textContent=result.errors.join('；');return;}const updated={id:id(),plant:st,params:next,result,source:plan.source};cards.set(updated.id,updated);render(card,updated);toast('演示方案已重新生成');});details.append(form);return details;
 }
 function render(card,plan){const p=plan.params,r=plan.result,saved=state.applied[plan.plant.id]?.id===plan.id?state.applied[plan.plant.id]:null,active=saved?.status==='done',pending=saved?.status==='pending',sending=submitting.has(plan.plant.id);card.className='so-card so-'+p.mode;card.dataset.soId=plan.id;card.replaceChildren();const head=el('div','so-card-head'),t=el('div');t.append(el('strong','',title(p)),el('small','',plan.plant.name+' · SOC '+p.min+'%–'+p.max+'%'));head.append(el('span','so-mode-icon',modeIcon[p.mode]),t,el('span','so-status',sending?'正在提交':pending?'已下达 · 待执行':active?'指令已执行':saved?.status==='failed'?'执行失败':saved?.status==='unknown'?'结果待核实':'待确认'));card.append(head);
  const metrics=el('div','so-metrics');
  if(p.mode==='backup')metrics.append(metric('停电前目标',p.reserveSOC+'%',n(r.reserveEnergy)+' kWh可用电量'),metric('停电时段',p.start+':00–'+p.end+':00','共'+(p.end-p.start)+'小时'),metric('保守可供',n(r.coverageHours)+'小时','重要负载 '+p.criticalKw+' kW'));
  else if(p.mode==='life')metrics.append(metric('电池SOC范围',p.min+'%–'+p.max+'%','限制深充深放'),metric('等效循环',n(r.cycles,2)+'次/日','演示估算'),metric('循环减少',n(r.cycleReduction)+'%','相对收益优先示例'));
  else metrics.append(metric('演示节费','¥'+n(r.saving,2)+'/日','非实际收益承诺'),metric('SOC硬约束',p.min+'%–'+p.max+'%','不突破工作边界'),metric('经济目标',n(r.savingPercent)+'%','相对无储能示例电费'));
  card.append(metrics,chart(plan));const explain={backup:'先在停电前预留电量，再为重要负载供电。优先保供，可能牺牲部分价差收益。',life:'减少深充深放和电量吞吐，优先保护电池；可能少一些短期收益，实际寿命需结合设备评估。',profit:'把SOC边界作为硬约束，在演示候选方案中优先选择节费较高的一组。',arbitrage:'低谷充电、高峰为负载供电；结合SOC、功率限制和循环代价，减少不必要的频繁充放电。'};if(p.mode==='backup')card.append(el('small','so-note','按停电期间光伏不供电保守测算；设备离网能力尚未核验。'));card.append(el('p','so-takeaway','策略要点：'+(title(p)==='自定义多目标权衡策略'?'按自定义权重平衡收益、循环与备电，在硬约束内选择候选方案。':explain[p.mode])));
  const w=M.percentWeights(p.weights);card.append(el('div','so-weights','目标权重：收益 '+w.income+'% · 寿命 '+w.life+'% · 备电 '+w.reserve+'%'));
  const blocked=!r.feasible||(['profit','arbitrage'].includes(p.mode)&&r.saving<=0);if(blocked)card.append(el('p','so-error',!r.feasible?'当前容量、功率或充电准备时间不足以覆盖备用目标，须降低负载或调整停电时段。':'此组演示参数下没有经济节费优势，建议调整后再应用。'));
  const confirm=el('div','so-confirm');confirm.append(el('strong','',sending?'正在提交指令…':pending?'指令已下达，等待管理端执行':active?'✓ 策略指令已执行':saved?.status==='failed'?'策略指令执行失败':saved?.status==='unknown'?'指令结果待核实':'是否下达该策略指令？'),el('small','',saved?.message||'下达后由仿真管理端执行，按电站当地仿真时间安排下一天的24小时调度。'));const actions=el('div','so-actions'),apply=btn(sending?'正在提交…':pending?'等待执行…':saved?.status==='unknown'?'查询执行结果':active?'撤销策略':saved?.action==='cancel'?'重试撤销':'确认下达指令',()=>saved?.status==='unknown'?pollCommands(true):active||saved?.action==='cancel'?undo(plan.plant.id):applyPlan(plan),'so-primary');apply.disabled=blocked||pending||sending;actions.append(btn(saved?'查看策略中心':'暂不采用',()=>{if(saved){manageApplied();return;}card.classList.add('so-dismissed');toast('已暂不采用，此方案未下达');}),apply);confirm.append(actions);card.append(confirm,controls(plan,card,apply),assumptions(plan),el('small','so-note','曲线与价格为测算假设；指令作用于仿真电站，实际出力受实时SOC、功率和并网约束限制。'));
 }
 function refresh(){const list=layer.querySelector('.so-applied-list');if(list&&!layer.hidden)renderApplied(list);const banner=document.querySelector('.so-home');if(banner)banner.hidden=state.snoozeUntil>Date.now();document.querySelectorAll('[data-so-id]').forEach(card=>{const p=cards.get(card.dataset.soId);if(p)render(card,p);});}
 function saveDispatch(next){state=next;try{localStorage.setItem(KEY,JSON.stringify(next));}catch{}refresh();}
 async function applyPlan(plan){
  const pid=plan.plant.id;if(!plan.result.feasible||submitting.has(pid)||state.applied[pid]?.status==='pending')return;
  if(!plants().some(p=>p.id===pid)||pid==='demo'){toast('请先连接目标电站');return;}
  submitting.add(pid);refresh();
  try{
   plan.commandId=plan.commandId||id();const result=await global.AppBridge.command({id:plan.commandId,type:'strategy',plantId:pid,planId:plan.id,min:plan.params.min,max:plan.params.max,rows:plan.result.rows.map(r=>({hour:r.hour,batKw:r.batKw}))});
   const c=result.command;saveDispatch({...state,applied:{...state.applied,[pid]:{id:plan.id,plantId:pid,plantName:plan.plant.name,params:plan.params,commandId:c.id,status:c.status==='done'?(c.ok?'done':'failed'):'pending',appliedAt:Date.now(),message:c.msg||'已进入控制队列，等待仿真管理端确认。'}}});
   toast(c.status==='done'?(c.ok?'策略指令已执行':c.msg||'策略执行失败'):'已下达策略指令，等待执行');void pollCommands();
  }catch(e){
   if(e.status||/尚未配置|控制口令/.test(e.message))toast('指令未下达：'+e.message);
   else{saveDispatch({...state,applied:{...state.applied,[pid]:{id:plan.id,plantId:pid,plantName:plan.plant.name,params:plan.params,commandId:plan.commandId,status:'unknown',appliedAt:Date.now(),message:'未收到服务器确认，请先查询执行结果，避免重复下达。'}}});toast('暂未收到下达确认，请查询执行结果');}
  }finally{submitting.delete(pid);refresh();}
 }
 async function undo(pid){const saved=state.applied[pid];if(!saved||submitting.has(pid)||saved.status==='pending')return;const cancelId=saved.cancelCommandId||id();submitting.add(pid);refresh();try{const result=await global.AppBridge.command({id:cancelId,type:'strategy',plantId:pid,planId:saved.id,cancel:true});saveDispatch({...state,applied:{...state.applied,[pid]:{...saved,action:'cancel',commandId:result.command.id,cancelCommandId:result.command.id,status:'pending',appliedAt:Date.now(),message:'已下达撤销指令，等待管理端执行。'}}});toast('已下达撤销指令，等待执行');void pollCommands();}catch(e){if(e.status||/尚未配置|控制口令/.test(e.message))toast('撤销指令未下达：'+e.message);else{saveDispatch({...state,applied:{...state.applied,[pid]:{...saved,action:'cancel',commandId:cancelId,cancelCommandId:cancelId,status:'unknown',appliedAt:Date.now(),message:'未收到撤销确认，请先查询执行结果。'}}});toast('暂未收到撤销确认，请查询执行结果');}}finally{submitting.delete(pid);refresh();}}
 async function pollCommands(force=false){if(polling)return;polling=true;try{for(const [pid,s] of Object.entries(state.applied)){if(s.status!=='pending'&&!(force&&s.status==='unknown'))continue;let c;try{c=await global.AppBridge.acknowledgment(s.commandId);}catch{}if(state.applied[pid]?.commandId!==s.commandId)continue;const next=JSON.parse(JSON.stringify(state));if(c?.status==='done'){if(c.ok&&s.action==='cancel')delete next.applied[pid];else{next.applied[pid].status=c.ok?'done':'failed';next.applied[pid].message=c.msg||'管理端已返回执行结果';if(!c.ok){const plan=cards.get(s.id);if(plan)delete plan.commandId;delete next.applied[pid].cancelCommandId;}}saveDispatch(next);toast(c.ok?(s.action==='cancel'?'策略已撤销':'策略指令已执行'):c.msg||'策略执行失败');}else if(c?.status==='expired'){next.applied[pid].status='failed';next.applied[pid].message='指令已超时，请确认管理端已运行并刷新到最新版本后重试。';const plan=cards.get(s.id);if(plan)delete plan.commandId;delete next.applied[pid].cancelCommandId;saveDispatch(next);toast('指令执行超时，未确认生效');}else if(Date.now()-s.appliedAt>60000){next.applied[pid].status='unknown';next.applied[pid].message='暂时无法取得执行结果，请恢复连接后查询，避免重复下达。';saveDispatch(next);}}}finally{polling=false;}}
 setInterval(()=>{void pollCommands();},1500);
 function start(params,st=plants()[0],source='chat'){close();chat();const result=M.solve(params,st);if(result.errors.length){addMsg('ai','请调整策略条件：'+result.errors.join('；'));return;}const row=addMsg('ai',source==='proactive'?'小源建议：可先比较这份充放电方案，再决定是否采用。':'已生成一份多目标充放电演示方案，请查看目标、约束和曲线。');const card=el('div','so-card'),plan={id:source==='saved'&&state.applied[st.id]?state.applied[st.id].id:id(),plant:st,params,result,source};cards.set(plan.id,plan);row.querySelector('.bubble').append(card);render(card,plan);requestAnimationFrame(()=>row.scrollIntoView({block:'start',behavior:'smooth'}));}
 function paramsFor(mode,st){const p=M.defaults(mode);p.criticalKw=Math.max(.5,Math.round(Math.min(st.batKw*.1,st.batKwh*.1)*10)/10);return p;}
 function recommend(mode='arbitrage',pid){if(mode==='arbitrage'&&global.SolarReminders){close();global.SolarReminders.replaySaving();return;}const st=plant(pid),p=paramsFor(mode,st),r=M.solve(p,st);const title=mode==='backup'?'小源建议：提前预留备用电':mode==='life'?'小源建议：评估保守充放电':'小源发现一个省钱机会';show(title,body=>{
   body.append(el('p','so-proactive-intro',mode==='backup'?'停电风险演示：优先为重要负载预留电量，先确认备用目标与时段。':mode==='life'?'温升提醒后，可评估更保守的SOC与出力方案；策略演示不能替代故障排查。':'演示峰谷价差存在优化空间，可把充电移到低价时段、高价时段用储能为负载供电。'));
   const tiles=el('div','so-metrics');tiles.append(metric(mode==='arbitrage'?'预计每日节省':'推荐目标',mode==='arbitrage'?'¥'+n(r.saving,2):mode==='backup'?'备电优先':'寿命优先','演示测算'),metric('推荐策略',mode==='arbitrage'?'谷充峰放':M.presets[mode].name,st.name));body.append(tiles,chart({params:p,result:r}),el('small','so-note','以假设峰谷电价和负载测算，不代表实际天气、电价或故障诊断。'));
   const detail=el('details','so-assumptions');detail.append(el('summary','','查看详情'),el('p','',`电池${n(st.batKwh)} kWh / ${n(st.batKw)} kW；演示谷价${p.lowPrice}、峰价${p.highPrice}元/kWh。将比较4组充放电强度，SOC约束${p.min}%–${p.max}%。`));body.append(detail);const a=el('div','so-actions');a.append(btn('稍后再看',()=>{persist({...state,snoozeUntil:Date.now()+86400000});close();}),btn('去优化',()=>start(p,st,'proactive'),'so-primary'));body.append(a,el('small','so-note','主动推荐演示 · 不会自动应用'));
  },true);}
 function workbench(){openChatSkill('battery');}
 function manageApplied(){
  show('已下达的策略',body=>{
   const list=el('div','so-applied-list');body.append(list);renderApplied(list);
  });
  void pollCommands(true);
 }
 function renderApplied(list){
  list.replaceChildren();
  const records=Object.values(state.applied);
  if(!records.length)list.append(el('p','so-note','此浏览器还没有下达的策略。'));
  const labels={pending:'待执行',done:'已执行',failed:'执行失败',unknown:'结果待核实'};
  for(const record of records){
   const card=el('div','so-applied');
   const revoke=btn('撤销策略',()=>undo(record.plantId));
   revoke.disabled=record.status!=='done'||submitting.has(record.plantId);
   card.append(el('strong','',record.plantName+' · '+title(record.params)),
    el('p','',`SOC ${record.params.min}%–${record.params.max}% · ${labels[record.status]||'待核实'}`),
    btn('查看方案',()=>start(record.params,plant(record.plantId),'saved')),revoke);
   if(record.status==='unknown')card.append(btn('查询执行结果',()=>pollCommands(true)));
   list.append(card);
  }
 }
 function handle(q){
  if(/^(查看|打开)?(已下达的策略|我的策略|策略中心)[。！？?\s]*$/.test(q)){manageApplied();return true;}
  if(/^(查看|打开)?(多目标)?策略(优化|寻优|调优)?[。！？?\s]*$/.test(q)){workbench();return true;}
  const p=M.parse(q.replace(/^针对「[^」]+」，/,''));if(!p)return false;
  const st=target(q);p.criticalKw=paramsFor(p.mode,st).criticalKw;start(p,st);return true;
 }
 function fromReminder(mode,pid){recommend(mode,pid);}
 function renderOpportunity(container,pid){const st=plant(pid),p=paramsFor('arbitrage',st),r=M.solve(p,st),box=el('div','so-card'),tiles=el('div','so-metrics');tiles.append(metric('预计每日节省','¥'+n(r.saving,2),'演示测算'),metric('推荐策略','谷充峰放',st.name));box.append(tiles,chart({params:p,result:r}),el('small','so-note','假设峰谷电价与负载 · SOC 20%–80% · 不会自动应用'));container.append(box);}
 // Rebuild old presentation-only records from their recorded metrics and period table.
 // There is no dispatch binding on archived plans.
 function restoreLegacy(message,source) {
   const text=message.text;
   if(!text.includes('目标权重') || !text.includes('测算假设与时段明细'))return false;
   const lines=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
   const chartHeading=/^明日(?:收益运行|充放电|备电)计划/;
   const oldChart=[...(source?.querySelectorAll('strong')||[])].find(e=>chartHeading.test(e.textContent));
   const oldCard=oldChart?.parentElement.parentElement;
   if(oldCard?.classList.contains('so-card') && oldCard.querySelector('svg'))return false;
   const index=lines.findIndex(line=>chartHeading.test(line));
   const station=lines.findIndex(line=>/·\s*SOC\s*\d/.test(line));
   if(!oldChart && (index<0 || station<1))return false;
   const oldHead=oldCard?.firstElementChild, info=oldHead?.children[1];
   const titleText=info?.querySelector('strong')?.textContent || lines[station-1];
   const intro=source?.querySelector('p')?.textContent || lines[0];
   const row=addMsg('ai',intro);
   const box=el('section','so-card'), head=el('div','so-card-head'), name=el('div');
   name.append(el('strong','',titleText),el('small','',info?.querySelector('small')?.textContent || lines[station]));
   head.append(el('span','so-mode-icon',oldHead?.firstElementChild?.textContent || lines[station-2]),name,
     el('span','so-status',oldHead?.lastElementChild?.textContent || lines[station+1]));
   box.append(head);
   const metrics=el('div','so-metrics');
   if(oldHead?.nextElementSibling) {
     for(const node of oldHead.nextElementSibling.children) {
       const label=node.querySelector('small'),note=node.querySelector('span');
       const value=node.textContent.slice(label?.textContent.length||0, note ? -note.textContent.length : undefined);
       metrics.append(metric(label?.textContent||'',value,note?.textContent||''));
     }
   } else for(let i=station+2;i+2<index;i+=3)metrics.append(metric(lines[i],lines[i+1],lines[i+2]));
   box.append(metrics);
   const graph=el('div','so-chart');
   graph.append(el('strong','',oldChart?.textContent || lines[index]));
   const table=oldCard?.querySelector('table');
   const endpoints=[];
   for(const tr of table?.rows||[]) {
     const end=tr.cells[0]?.textContent.match(/[–—-](\d{1,2}):00/);
     const soc=tr.cells[2]?.textContent.match(/^([\d.]+)%$/);
     if(end && soc && +end[1]<=24 && +soc[1]<=100)endpoints.push([+end[1],+soc[1]]);
   }
   if(endpoints.length>1){
     graph.append(el('small','so-legend','历史时段末 SOC（%）'));
     const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
     svg.setAttribute('viewBox','0 0 320 105');
     const line=document.createElementNS(svg.namespaceURI,'polyline');
     line.setAttribute('points',endpoints.map(([h,v])=>(12+h*12)+','+(90-v*.8)).join(' '));
     line.setAttribute('stroke','var(--chart-soc)');line.setAttribute('stroke-width','2.3');line.setAttribute('fill','none');
     svg.append(line);
     for(const [h,v] of endpoints){
       const label=document.createElementNS(svg.namespaceURI,'text');
       label.setAttribute('x',12+h*12);label.setAttribute('y',100);label.setAttribute('font-size','8');
       label.setAttribute('fill','var(--chart-axis)');
       label.setAttribute('text-anchor','middle');label.textContent=h+':00';svg.append(label);
     }
     graph.append(svg);
   }else graph.append(el('small','so-legend','此记录未保存曲线采样点'));
   box.append(graph);
   if(oldCard){
     for(const node of [...oldChart.parentElement.parentElement.children].slice(3)){
       const copy=node.cloneNode(true);
       if(copy.matches('details'))copy.className=copy.querySelector('table')?'so-assumptions':'so-controls';
       else if(copy.textContent.startsWith('目标权重'))copy.className='so-weights';
       else if(copy.textContent.startsWith('策略要点'))copy.className='so-takeaway';
       else if(copy.querySelector('strong'))copy.className='so-confirm';
       copy.querySelector('table')?.classList.add('so-table');
       box.append(copy);
     }
   }else {
     const start=lines.findIndex(line=>line.startsWith('策略要点'));
     for(const line of lines.slice(start>=0?start:index+1))box.append(el('p',line.startsWith('目标权重')?'so-weights':'so-note',line));
   }
   row.querySelector('.bubble').append(box);
   return true;
 }
 global.StrategyDemo=Object.freeze({handle,restoreLegacy,open:workbench,manageApplied,fromReminder,renderOpportunity,optimize(pid){const st=plant(pid);start(paramsFor('arbitrage',st),st,'proactive');},optimizeBackup(pid,reserve=60){const st=plant(pid),p=paramsFor('backup',st);p.reserveSOC=reserve;start(p,st,'proactive');}});
 global.SolarReminders?.refresh();
})(globalThis);
