(function(global){
 'use strict';
 const M=global.StrategyDemoModel,KEY='solar-strategy-demo-v1',screen=document.querySelector('.screen');if(!M||!screen)return;
 let state={applied:{},previous:{},snoozeUntil:0},focus=null,pendingConfirmation=null,lastConfirmedConversation=null;
 const cards=new Map();
 const confirmationHint='点「发送确认」或回复「确认」。';
 try{const s=JSON.parse(localStorage.getItem(KEY)||'null');if(s?.applied&&s?.previous)state={...state,...s};}catch{}
 state.applied=Object.fromEntries(Object.entries(state.applied).filter(([,p])=>p?.demo===true||p?.commandId));
 const submitting=new Set();let polling=false;
 const dispatchKey=(pid,holiday=false,demo=false)=>(demo?'demo:':'')+(holiday?'holiday:':'')+pid;
 function savedPlan(plan){
  for(const demo of [true,false]){
   const saved=state.applied[dispatchKey(plan.plant.id,!!plan.holiday,demo)];
   if(saved?.id===plan.id)return saved;
  }
  return null;
 }
 const dispatchPending=record=>['pending','unknown'].includes(record?.status);
 const waitingForDispatch=pid=>dispatchPending(state.applied[pid])||dispatchPending(state.applied[dispatchKey(pid,true)]);
 const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
 const btn=(text,fn,cls='')=>{const b=el('button',cls,text);b.type='button';b.addEventListener('click',fn);return b;};
 const id=()=>global.crypto?.randomUUID?.()||'plan-'+Date.now()+'-'+Math.random().toString(36).slice(2);
 const n=(value,d=1)=>Number(value).toLocaleString('zh-CN',{maximumFractionDigits:d});
 function title(p){const d=M.presets[p.mode],w=M.weights(p.weights),b=M.weights(d);return ['income','life','reserve'].every(k=>Math.abs(w[k]-b[k])<.001)?d.name:'自定义多目标权衡策略';}
 const modeIcon={backup:'♧',life:'♧',profit:'▥',arbitrage:'ϟ'};
 function plants(){try{if(PLANTS.length)return PLANTS.map(p=>({id:p.id,name:p.name,city:p.city,batKwh:p.cfg?.batKwh||p.batKw*p.batHours,batKw:p.batKw,pvKwp:p.cfg?.pvKwp,loadPeak:p.cfg?.loadPeak,loadScale:p.loadScale,gridKw:p.cfg?.gridKw,eff:p.cfg?.eff,soc:p.soc,min:p.socMin,max:p.socMax,tz:p.tz,closed:p.closed,gridOut:p.gridOut,backupState:p.backupState}));}catch{}return [{id:'demo',name:'演示电站',batKwh:215,batKw:100,pvKwp:120,loadPeak:70,gridKw:200,eff:.96,soc:30,min:10,max:98}];}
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
  form.addEventListener('input',()=>{plan.needsRegeneration=true;apply.disabled=true;error.textContent='参数已修改，请重新生成方案。';});
  const generate=el('button','so-primary','重新生成方案');generate.type='submit';form.append(generate);form.noValidate=true;
  form.addEventListener('submit',e=>{e.preventDefault();const next={...p,weights:{...p.weights}};for(const key of ['min','max','initialSOC','start','end','reserveSOC','criticalKw','lowPrice','normalPrice','highPrice'])if(form.elements.namedItem(key))next[key]=Number(form.elements.namedItem(key).value);for(const key of ['income','life','reserve'])next.weights[key]=Number(form.elements.namedItem(key).value);const st=plant(select.value),result=M.solve(next,st);if(result.errors.length){error.textContent=result.errors.join('；');return;}const updated={id:id(),plant:st,params:next,result,source:plan.source};registerPlanConfirmation(updated);cards.set(updated.id,updated);render(card,updated);toast('演示方案已重新生成');});details.append(form);return details;
 }
 const socRange = (min,max) => min+'%～'+max+'%';
 function socComparisonRange(min,max,label){
  const range=el('div','so-range'), track=el('div','so-range-track');
  const offset=el('span'), fill=el('span','so-range-fill');
  if(min){offset.style.width=min+'%';track.append(offset);}
  fill.style.width=(max-min)+'%';
  track.append(fill);
  range.append(el('strong','',label),track);
  return range;
 }
 function strategyAction(plan,saved,sending,blocked,style){
  const pending=saved?.status==='pending', active=saved?.status==='done';
  const manage=active||saved?.status==='unknown'||saved?.action==='cancel';
  const apply=btn(sending?'正在提交…':pending?'等待执行…':saved?.status==='unknown'?'查询执行结果':active?'撤销策略':saved?.action==='cancel'?'重试撤销':'发送确认',
   ()=>saved?.status==='unknown'?pollCommands(true):active||saved?.action==='cancel'?undo(saved):submitConfirmation(plan.confirmation),style);
  apply.disabled=pending||sending||(!manage&&(blocked||plan.needsRegeneration||!isPendingConfirmation(plan.confirmation)));
  return apply;
 }
 function renderSocComparison(card,plan,saved,sending,blocked){
  const {params:p,result,original}=plan, days=30;
  const heading=el('h3','so-comparison-title','个性化 AI 光储策略');
  const battery=el('span','so-comparison-icon','ϟ');
  battery.setAttribute('aria-hidden','true');
  heading.prepend(battery);
  const table=el('table','so-comparison-table'), head=el('thead'), body=el('tbody');
  const header=el('tr');
  for(const label of ['对比指标','原有策略','调整后策略']){
   const cell=el('th','',label);
   cell.scope='col';
   header.append(cell);
  }
  head.append(header);
  function compare(label,before,after){
   const row=el('tr'), name=el('th','',label);
   name.scope='row';
   row.append(name);
   for(const value of [before,after]){
    const cell=el('td');
    cell.append(value);
    row.append(cell);
   }
   body.append(row);
  }
  function estimate(value,unit){
   const cell=el('div','so-comparison-value');
   cell.append(el('strong','',value),el('small','',unit));
   return cell;
  }
  const money=value=>(value<0?'−':'')+'¥'+n(Math.abs(value),2);
  const monthlyCycles=r=>n(days*r.throughput/(2*r.cap),2);
  const before=original.saving*days, after=result.saving*days;
  compare('预计月收益',estimate(money(before),'元/月'),estimate(money(after),'元/月'));
  compare('SOC 区间',socComparisonRange(0,100,'全区间'),socComparisonRange(p.min,p.max,socRange(p.min,p.max)));
  compare('预计等效循环次数',estimate(monthlyCycles(original),'次/月'),estimate(monthlyCycles(result),'次/月'));
  table.append(head,body);

  const explanation=el('div','so-comparison-explanation'), label=el('strong','','策略解读');
  const sparkle=el('span','so-comparison-sparkle','✧');
  sparkle.setAttribute('aria-hidden','true');
  label.prepend(sparkle);
  const delta=after-before;
  const change=Math.abs(delta)<.005?'预计每月收益持平':'预计每月收益'+(delta>0?'增加':'减少')+n(Math.abs(delta),2)+'元';
  explanation.append(label,el('p','',`调整后，电池将按指定的 SOC 区间运行，${change}。AI 光储按小时安排充放电，优先提高区间内的收益。`));
  card.append(heading,el('p','so-comparison-subtitle','未来30天策略效果预测 · '+plan.plant.name),table,explanation,
   el('p','so-comparison-note','以上为仿真典型日折算的预测结果，实际收益及循环次数随电价、天气和用电情况变化。'));
  if(result.saving<=0)card.append(el('p','so-note','当前演示参数下预计没有节费收益。'));
  if(plan.dismissed){card.append(el('p','so-note',plan.closedReason));return;}
  if(sending||saved){
   const status=el('p','so-comparison-note',sending?'正在提交指令…':saved.demo?'演示策略已生效。'+saved.message:saved.message);
   status.setAttribute('role','status');
   card.append(status);
  }
  if(!saved)card.append(el('p','so-comparison-note',confirmationHint));
  card.append(strategyAction(plan,saved,sending,blocked,'so-comparison-apply'));
 }
 const backupClock=h=>String(h).padStart(2,'0')+':00';
 const backupWindowText=b=>b.date+' '+backupClock(b.start)+'–'+backupClock(b.end);
 const conversation=()=>typeof convoId==='undefined'?null:convoId;
 function isPendingConfirmation(request){
  return !!request&&request===pendingConfirmation&&request.conversation===conversation();
 }
 function dismissConfirmation(request,reason){
  if(!isPendingConfirmation(request))return false;
  pendingConfirmation=null;
  request.dismiss(reason);
  return true;
 }
 function clearConfirmation(reason){
  const previous=pendingConfirmation;
  pendingConfirmation=null;lastConfirmedConversation=null;
  if(reason&&previous?.conversation===conversation())previous.dismiss(reason);
 }
 function registerConfirmation(confirm,dismiss,backup=false){
  clearConfirmation('已有新的策略方案，请确认最新方案。');
  pendingConfirmation={confirm,dismiss,acceptBackupReply:backup,conversation:conversation()};
  return pendingConfirmation;
 }
 function submitConfirmation(request){
  if(isPendingConfirmation(request))return sendStrategyConfirmation();
 }
 function handleConfirmation(question){
  const reply=String(question||'').normalize('NFKC').trim().replace(/[。！!.]+$/,'').trim();
  const explicit=/^确认(?:执行|下发|启用|应用(?:策略)?)?$/.test(reply);
  const request=pendingConfirmation;
  if(!isPendingConfirmation(request)){
   if(explicit&&lastConfirmedConversation!==null&&lastConfirmedConversation===conversation()){
    addMsg('ai','这份策略已经确认。');return true;
   }
   lastConfirmedConversation=null;
   return false;
  }
  if(/^(不确认|暂不执行|暂不调整|暂不采用)$/.test(reply)||
     request.acceptBackupReply&&/^(暂不|取消|不要|不用|不行)$/.test(reply)){
   dismissConfirmation(request,'已取消本次策略。');addMsg('ai','已取消本次策略。');return true;
  }
  if(!explicit&&!(request.acceptBackupReply&&/^(ok|好的?|可以|同意)$/i.test(reply))){
   request.acceptBackupReply=false;return false;
  }
  pendingConfirmation=null;
  const accepted=request.confirm();
  if(accepted===false)pendingConfirmation=request;
  else if(accepted===true)lastConfirmedConversation=request.conversation;
  return true;
 }
 function registerPlanConfirmation(plan){
  if(!plan.holiday&&!plan.result.feasible){
   clearConfirmation('已有新的策略方案，请重新测算后确认。');return;
  }
  plan.confirmation=registerConfirmation(()=>confirmPlan(plan),reason=>{
   plan.dismissed=true;plan.closedReason=reason;refresh();
  },!!plan.backup);
 }
 function confirmPlan(plan){
  if(plan.needsRegeneration){
   addMsg('ai','策略参数已修改，请先重新生成方案，再发送确认。');return false;
  }
  const scheduled=plan.holiday||plan.backup;
  if(scheduled&&strategyDay(plan.plant,1)!==scheduled.date){
   plan.dismissed=true;
   plan.closedReason=plan.holiday?'预约日期已变化，请重新测算。':'备电日期已变化，请重新测算后确认。';
   refresh();addMsg('ai',plan.closedReason);return;
  }
  return applyPlan(plan);
 }
 const strategyNow=()=>typeof SIMSTATE!=='undefined'&&SIMSTATE?.time?.anchored&&Number.isFinite(SIMSTATE.time.utc)?SIMSTATE.time.utc:Date.now();
 const strategyDay=(st,offset=0)=>M.holidayDate(st.tz||'Asia/Shanghai',strategyNow(),offset);
 function startBackup(params,st){
  close();chat();
  clearConfirmation('已有新的备电请求，请确认新方案。');
  if(!params.scheduledBackup){addMsg('ai','请告诉我明天停电的起止整点，例如「明天10点到16点停电」。');return;}
  const result=M.planBackup(params,{...st,closed:false});
  if(result.error||!result.feasible){addMsg('ai',result.error||'预计停电前无法备足可用电量。请核对储能状态或调整停电时段后再测算。');return;}
  const backup={date:strategyDay(st,1),start:params.start,end:params.end,criticalKw:params.criticalKw,reserveKwh:result.reserveKwh};
  const plan={id:id(),plant:st,params,backup,result};
  registerPlanConfirmation(plan);
  showBackupResult(plan);
 }
 function showBackupResult(plan){
  close();chat();
  cards.set(plan.id,plan);
  const row=addMsg('ai',''), card=el('section','so-backup-progress');
  row.querySelector('.bubble').append(card);
  render(card,plan);
  requestAnimationFrame(()=>row.scrollIntoView({block:'start',behavior:'smooth'}));
 }
 function backupChart(plan){
  const box=el('figure','so-backup-chart'), head=el('figcaption','so-backup-chart-title');
  head.append(el('strong','','能量分析'),el('small','','预计功率（kW） · 仿真'));
  const plot=el('div','so-backup-plot'), scale=el('div','so-backup-scale'), area=el('div');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const rows=plan.result.rows;
  const peak=Math.max(.1,...rows.flatMap(r=>[r.load,Math.abs(r.batKw),r.grid]));
  const magnitude=10**Math.floor(Math.log10(peak/2));
  const power=Math.ceil(peak/(2*magnitude))*2*magnitude;
  const y=value=>+(72-value/power*60).toFixed(3), x=hour=>+(hour/24*100).toFixed(3);
  const path=key=>rows.map(({hour,[key]:value},i)=>(i?'V':'M0 ')+y(value)+'H'+x(hour+1)).join('');
  for(const tick of [power,power/2,0,-power/2,-power])scale.append(el('span','',n(tick,2)));
  svg.setAttribute('viewBox','0 0 100 144');
  svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('role','img');
  svg.setAttribute('aria-label','能量分析预计功率。停电时电网功率为零，储能优先为重要负载供电。');
  svg.innerHTML='<rect class="so-backup-outage-band" x="'+x(plan.backup.start)+'" y="12" width="'+(x(plan.backup.end)-x(plan.backup.start))+'" height="120"></rect>'+
   '<path class="so-backup-grid" d="M0 12H100 M0 42H100 M0 102H100 M0 132H100"></path><path class="so-backup-zero" d="M0 72H100"></path>'+
   '<path class="so-backup-line so-backup-grid-series" d="'+path('grid')+'"></path>'+
   '<path class="so-backup-line so-backup-storage-series" d="'+path('batKw')+'"></path>'+
   '<path class="so-backup-line so-backup-load-series" d="'+path('load')+'"></path>';
  const times=el('div','so-backup-times');
  for(const hour of [0,6,12,18,24])times.append(el('span','',backupClock(hour)));
  area.append(svg,times);plot.append(scale,area);
  const legend=el('div','so-backup-legend');
  for(const [name,cls] of [['负载','so-backup-load-series'],['储能','so-backup-storage-series'],['电网','so-backup-grid-series'],['停电时段','so-backup-outage-band']]){
   const item=el('span',cls);item.append(el('i'),el('span','',name));legend.append(item);
  }
  box.append(head,plot,legend,el('small','so-backup-note','储能正值为放电，负值为充电。仿真预测按光伏出力为 0 测算。'));
  return box;
 }
 function backupStatus(plan,saved){
  if(saved?.demo)return '已下发（演示）';
  const live=plants().find(st=>st.id===plan.plant.id)?.backupState;
  return live?.planId===plan.id&&live.ready?'已备足':'已下发';
 }
 function updateBackupReadiness(){
  for(const card of document.querySelectorAll('.so-backup-result')){
   const status=card.querySelector('.so-backup-status');
   const plan=cards.get(card.dataset.soId);
   if(!plan?.backup||!status)continue;
   const text=backupStatus(plan,savedPlan(plan));
   if(status.textContent!==text)status.textContent=text;
  }
 }
 function renderBackup(card,plan,saved,sending){
  const draft=isPendingConfirmation(plan.confirmation);
  const done=saved?.status==='done'&&saved.action!=='cancel';
  const labels={pending:'等待回执',unknown:'结果待核实',failed:'下发失败'};
  const status=draft?'待确认':done?backupStatus(plan,saved):sending?'正在下发':labels[saved?.status]||(plan.closedReason?'已关闭':'未下发');
  card.className='so-card so-backup-card'+(done?' so-backup-result':'');
  const head=el('header','so-backup-head'), title=el('h3','','稳定供电策略');
  const badge=el('span','so-backup-status'+(done?' is-issued':''),status);
  badge.setAttribute('role','status');
  head.append(title,badge);
  const summary=el('div','so-backup-summary'), target=el('div','so-backup-target'), outage=el('div','so-backup-window');
  target.append(el('small','','备用电量目标'),el('strong','',n(plan.backup.reserveKwh,2)+' 度可用电'),
   el('small','',plan.backup.date+' '+backupClock(plan.backup.start)+' 前备足'));
  outage.append(el('small','','预计停电时段'),el('strong','',backupClock(plan.backup.start)+'–'+backupClock(plan.backup.end)),
   el('small','','优先为重要负载供电 · '+n(plan.backup.criticalKw,2)+' kW'));
  summary.append(target,outage);
  card.append(head,el('p','so-backup-note',plan.plant.name+' · 仿真电站当地时间'),summary);
  if(draft){
   const {needed,delivered,reserveKwh}=plan.result;
   const coverage=delivered>=needed-1e-6
    ?(reserveKwh>needed?'另留 '+n(reserveKwh-needed,2)+' 度余量。':'预计可覆盖整个停电时段。')
    :'预计只能供 '+n(delivered,2)+' 度，按该负载折算约 '+n(delivered/plan.backup.criticalKw,2)+' 小时。';
   card.append(el('p','so-backup-coverage','预计重要负载需要 '+n(needed,2)+' 度电，'+coverage));
  }
  card.append(backupChart(plan));
  if(draft){
   card.append(el('p','so-backup-note',confirmationHint),btn('发送确认',()=>submitConfirmation(plan.confirmation),'so-backup-apply'));
  }else if(done){
   if(saved.demo){
    const actions=el('div','so-actions');
    actions.append(btn('撤销策略',()=>undo(saved)));
    card.append(el('small','so-backup-note',saved.message),actions);
   }
   else card.append(el('small','so-backup-note','电量在停电前达到备电目标后，状态将更新为「已备足」。'));
  }else{
   const message=plan.closedReason||saved?.message;
   if(message)card.append(el('p','so-backup-note',message));
   if(saved?.status==='unknown')card.append(btn('查询执行结果',()=>pollCommands(true),'so-backup-apply'));
  }
 }
 function holidayDateText(date){
  const [year,month,day]=date.split('-').map(Number);
  return year+'年'+month+'月'+day+'日 00:00';
 }
 function startHoliday({days,error},st){
  close();chat();
  clearConfirmation('已有新的节假日请求，请确认新方案。');
  if(error){addMsg('ai',error);return;}
  const result=M.holidayReserve(st);
  if(!result){addMsg('ai','缺少电站的负荷或储能参数，暂时无法估算节假日备电量。');return;}
  const holiday={date:strategyDay(st,1),resumeDate:strategyDay(st,1+days),days,...result};
  const intro=days===1?'收到。建议明天启用一天节假日模式，按假期用电需求调整充放电。':
   '收到。建议明天起连续 '+days+' 天启用节假日模式，按假期用电需求调整充放电。';
  const plan={id:id(),plant:st,holiday};
  registerPlanConfirmation(plan);
  showHoliday(plan,intro);
 }
 function showHoliday(plan,intro='节假日模式预约详情'){
  close();chat();
  cards.set(plan.id,plan);
  const row=addMsg('ai',intro),card=el('section','so-card');
  row.querySelector('.bubble').append(card);
  render(card,plan);
  requestAnimationFrame(()=>row.scrollIntoView({block:'start',behavior:'smooth'}));
 }
 function holidayReceipt(holiday,st){
  const today=strategyDay(st);
  return today>=holiday.resumeDate?'已结束':today>=holiday.date?'执行时段内':'已预约';
 }
 function renderHoliday(card,plan,saved,sending){
  const h=plan.holiday, done=saved?.status==='done', pending=saved?.status==='pending';
  const labels={pending:'等待管理端确认',unknown:'结果待核实',failed:'预约未确认'};
  const receipt=done?holidayReceipt(h,plan.plant):null;
  const label=sending?'正在提交…':plan.dismissed?'已关闭':receipt?receipt+(saved.demo?'（演示）':''):labels[saved?.status]||'待确认';
  const head=el('header','so-holiday-head'),title=el('h3','','节假日模式');
  const badge=el('span','so-holiday-state'+(done?' is-confirmed':''),label);
  badge.setAttribute('role','status');
  head.append(title,badge);
  const period=el('div','so-holiday-period');
  period.append(el('small','',plan.plant.name+' · 计划生效 · 电站当地时间'),
   el('strong','',holidayDateText(h.date)+' 起 · '+(h.days===1?'仅 1 天':'连续 '+h.days+' 天')),
   el('small','',holidayDateText(h.resumeDate)+' 自动恢复原策略'));
  const reserve=el('div','so-holiday-reserve'),values=el('div','so-holiday-values');
  const change=Math.round((h.normalReserveKwh-h.reserveKwh)*100)/100;
  const arrow=el('span','so-holiday-arrow','→');
  arrow.setAttribute('aria-hidden','true');
  for(const [caption,kwh] of [['日常策略',h.normalReserveKwh],['节假日模式',h.reserveKwh]]){
   if(values.children.length)values.append(arrow);
   const item=el('div');
   item.append(el('small','',caption),el('strong','',n(kwh,2)+' 度'));
   values.append(item);
  }
  values.append(el('strong','so-holiday-delta',change>0?'预计少留 '+n(change,2)+' 度':'预计备电目标不变'));
  reserve.append(el('small','','可用备电目标 · 仿真估算'),values,el('small','','按预计值守负荷预留 2 小时备电，假期值守负荷按日常的 75% 估算。'));
  card.append(head,period,reserve);
  const footer=el('div','so-holiday-footer');
  const prompt=el('strong','',plan.dismissed?plan.closedReason||'继续使用原充放电策略。':done?receipt==='已结束'?(saved.demo?'演示节假日时段已结束。':'节假日时段已结束，电站恢复原调度。'):'节假日模式已安排。':
   label==='待确认'?'是否确认预约节假日模式？':label);
  footer.append(prompt);
  const detail=saved?.message||(isPendingConfirmation(plan.confirmation)?confirmationHint:'');
  if(detail)footer.append(el('small','',detail));
  if(!plan.dismissed&&!sending&&!pending){
   const actions=el('div','so-actions');
   if(saved?.status==='unknown')actions.append(btn('查询执行结果',()=>pollCommands(true),'so-primary'));
   else if(done&&receipt!=='已结束'){
    actions.append(btn('撤销预约',()=>undo(saved)));
   }else if(!done){
    if(saved?.action==='cancel')actions.append(btn('重试撤销',()=>undo(saved)));
    else if(isPendingConfirmation(plan.confirmation))actions.append(btn('暂不调整',()=>{
     dismissConfirmation(plan.confirmation,'已取消，继续使用原充放电策略。');
    }),btn('发送确认',()=>submitConfirmation(plan.confirmation),'so-primary'));
   }
   if(actions.children.length)footer.append(actions);
  }
  card.append(footer);
 }
 function renderBalanced(card,plan,saved,sending,blocked){
  const {params,result,plant,monthlyCycleReduction}=plan;
  const head=el('div','so-card-head'), heading=el('div');
  heading.append(el('strong','',title(params)),el('small','',plant.name+' · SOC '+socRange(params.min,params.max)));
  head.append(heading);
  const estimate=monthlyCycleReduction===0?'预计每月电池等效循环次数持平':
   '预计每月'+(monthlyCycleReduction>0?'减少':'增加')+' '+n(Math.abs(monthlyCycleReduction),2)+' 次电池等效循环';
  card.append(head,metric('电池等效循环',estimate,'与同一电站的默认收益优先策略相比，按典型日仿真折算 30 天。'));

  const labels={pending:'指令已下达，等待管理端执行',done:'策略指令已执行',failed:'策略指令执行失败',unknown:'指令结果待核实'};
  const confirm=el('div','so-confirm');
  const status=el('strong','',sending?'正在提交指令…':plan.dismissed?plan.closedReason||'已暂不执行':saved?.demo?'演示策略已生效':labels[saved?.status]||'是否确认执行该策略？');
  status.setAttribute('role','status');
  confirm.append(status);
  if(!plan.dismissed)confirm.append(el('small','',saved?.message||(result.feasible?confirmationHint:'当前测算未生成可执行的调度。')));
  if(!plan.dismissed){
   const actions=el('div','so-actions');
   if(isPendingConfirmation(plan.confirmation))actions.append(btn('暂不执行',()=>dismissConfirmation(plan.confirmation,'已暂不执行')));
   actions.append(strategyAction(plan,saved,sending,blocked,'so-primary'));
   confirm.append(actions);
  }
  card.append(confirm);
 }
 function render(card,plan){
  const p=plan.params,r=plan.result,saved=savedPlan(plan);
  const active=saved?.status==='done',pending=saved?.status==='pending',sending=!!saved&&!saved.demo&&submitting.has(plan.plant.id);
  card.className='so-card so-'+(plan.holiday?'holiday':p.mode);card.dataset.soId=plan.id;card.replaceChildren();
  if(plan.holiday){renderHoliday(card,plan,saved,sending);return;}
  if(plan.backup){renderBackup(card,plan,saved,sending);return;}
  const blocked=!r.feasible;
  if(p.mode==='balanced'){renderBalanced(card,plan,saved,sending,blocked);return;}
  if(plan.original){
   card.className+=' so-soc-comparison';
   renderSocComparison(card,plan,saved,sending,blocked);
   return;
  }
  const head=el('div','so-card-head'),t=el('div');t.append(el('strong','',title(p)),el('small','',plan.plant.name+' · SOC '+p.min+'%–'+p.max+'%'));
  const stateLabel=plan.dismissed?plan.closedReason:saved?.demo?'已生效（演示）':sending?'正在提交':pending?'已下达 · 待执行':active?'指令已执行':saved?.status==='failed'?'执行失败':saved?.status==='unknown'?'结果待核实':'待确认';
  head.append(el('span','so-mode-icon',modeIcon[p.mode]),t,el('span','so-status',stateLabel));card.append(head);
  const metrics=el('div','so-metrics');
  if(p.mode==='backup')metrics.append(metric('停电前目标',p.reserveSOC+'%',n(r.reserveEnergy)+' kWh可用电量'),metric('停电时段',p.start+':00–'+p.end+':00','共'+(p.end-p.start)+'小时'),metric('保守可供',n(r.coverageHours)+'小时','重要负载 '+p.criticalKw+' kW'));
  else if(p.mode==='life')metrics.append(metric('电池SOC范围',p.min+'%–'+p.max+'%','限制深充深放'),metric('等效循环',n(r.cycles,2)+'次/日','演示估算'),metric('循环减少',n(r.cycleReduction)+'%','相对收益优先示例'));
  else metrics.append(metric('演示节费','¥'+n(r.saving,2)+'/日','非实际收益承诺'),metric('SOC硬约束',p.min+'%–'+p.max+'%','不突破工作边界'),metric('经济目标',n(r.savingPercent)+'%','相对无储能示例电费'));
  card.append(metrics,chart(plan));const explain={backup:'先在停电前预留电量，再为重要负载供电。优先保供，可能牺牲部分价差收益。',life:'减少深充深放和电量吞吐，优先保护电池；可能少一些短期收益，实际寿命需结合设备评估。',profit:'把SOC边界作为硬约束，在演示候选方案中优先选择节费较高的一组。',arbitrage:'低谷充电、高峰为负载供电；结合SOC、功率限制和循环代价，减少不必要的频繁充放电。'};if(p.mode==='backup')card.append(el('small','so-note','按停电期间光伏不供电保守测算；设备离网能力尚未核验。'));card.append(el('p','so-takeaway','策略要点：'+(title(p)==='自定义多目标权衡策略'?'按自定义权重平衡收益、循环与备电，在硬约束内选择候选方案。':explain[p.mode])));
  const w=M.percentWeights(p.weights);card.append(el('div','so-weights','目标权重：收益 '+w.income+'% · 寿命 '+w.life+'% · 备电 '+w.reserve+'%'));
  if(blocked)card.append(el('p','so-error','当前容量、功率或充电准备时间不足以覆盖备用目标，须降低负载或调整停电时段。'));
  if(plan.dismissed)return;
  const confirm=el('div','so-confirm');
  confirm.append(el('strong','',stateLabel==='待确认'?'是否下达该策略指令？':stateLabel),
   el('small','',saved?.message||confirmationHint));
  const actions=el('div','so-actions'),apply=strategyAction(plan,saved,sending,blocked,'so-primary');
  actions.append(btn(saved?'查看策略中心':'暂不采用',()=>{
   if(saved){manageApplied();return;}
   dismissConfirmation(plan.confirmation,'已暂不采用');
  }),apply);
  confirm.append(actions);
  card.append(confirm,controls(plan,card,apply),assumptions(plan));
 }
 function refresh(){const list=layer.querySelector('.so-applied-list');if(list&&!layer.hidden)renderApplied(list);const banner=document.querySelector('.so-home');if(banner)banner.hidden=state.snoozeUntil>Date.now();document.querySelectorAll('[data-so-id]').forEach(card=>{const p=cards.get(card.dataset.soId);if(p)render(card,p);});}
 function saveDispatch(next){state=next;try{localStorage.setItem(KEY,JSON.stringify(next));}catch{}refresh();}
 function closeDemoPlan(record,reason){
  if(!record?.demo)return;
  const plan=cards.get(record.id);
  if(plan){plan.dismissed=true;plan.closedReason=reason;}
 }
 function applyPlan(plan){
  if(plan.dismissed||(!plan.holiday&&!plan.result.feasible))return;
  const pid=plan.plant.id,key=dispatchKey(pid,!!plan.holiday,true);
  const previous=state.applied[key];
  if(previous?.id===plan.id)return;
  closeDemoPlan(previous,'已替换（演示）');
  const message=plan.holiday?'节假日模式已预约（演示）':plan.backup?'备电策略已下发（演示）':title(plan.params)+'已生效（演示）';
  const record={id:plan.id,plantId:pid,plantName:plan.plant.name,plant:plan.plant,
   params:plan.params,demo:true,status:'done',appliedAt:Date.now(),message:'已保存到当前浏览器，可在策略中心查看。',
   ...(plan.backup&&{backup:plan.backup,forecast:plan.result}),...(plan.holiday&&{holiday:plan.holiday})};
  saveDispatch({...state,applied:{...state.applied,[key]:record}});
  addMsg('ai','收到，'+message+'。');
  return true;
 }
 async function undo(record){
  const {plantId:pid,holiday,demo}=record;
  const key=dispatchKey(pid,!!holiday,demo),saved=state.applied[key];
  if(saved?.id!==record.id)return;
  if(demo){
   const applied={...state.applied};
   delete applied[key];
   closeDemoPlan(saved,'已撤销（演示）');
   saveDispatch({...state,applied});
   toast(holiday?'已撤销演示预约':'已撤销演示策略');
   return;
  }
  if(submitting.has(pid)||waitingForDispatch(pid))return;
  const cancelId=saved.cancelCommandId||id();
  submitting.add(pid);refresh();
  try{
   const result=await global.AppBridge.command({id:cancelId,type:holiday?'holiday-strategy':'strategy',plantId:pid,planId:saved.id,cancel:true});
   const command=result.command;
   if(command.status==='done'&&command.ok){
    const applied={...state.applied};delete applied[key];
    const plan=cards.get(saved.id);if(plan?.holiday)plan.dismissed=true;
    saveDispatch({...state,applied});
    toast(holiday?'节假日预约已取消':'策略已撤销');
   }else{
    const failed=command.status==='done';
    saveDispatch({...state,applied:{...state.applied,[key]:{...saved,action:'cancel',commandId:command.id,
     cancelCommandId:failed?undefined:command.id,status:failed?'failed':'pending',appliedAt:Date.now(),
     message:command.msg||'已下达撤销指令，等待管理端执行。'}}});
    toast(command.msg||'已下达撤销指令，等待执行');void pollCommands();
   }
  }catch(e){
   if(e.status||/尚未配置|控制口令/.test(e.message))toast('撤销指令未下达：'+e.message);
   else{
    saveDispatch({...state,applied:{...state.applied,[key]:{...saved,action:'cancel',commandId:cancelId,cancelCommandId:cancelId,
     status:'unknown',appliedAt:Date.now(),message:'未收到撤销确认，请先查询执行结果，避免重复下达。'}}});
    toast('暂未收到撤销确认，请查询执行结果');
   }
  }finally{submitting.delete(pid);refresh();}
 }
 async function pollCommands(force=false){
  if(polling)return;
  polling=true;
  try{
   for(const [key,s] of Object.entries(state.applied)){
    if(s.status!=='pending'&&!(force&&s.status==='unknown'))continue;
    let c;try{c=await global.AppBridge.acknowledgment(s.commandId);}catch{}
    if(state.applied[key]?.commandId!==s.commandId)continue;
    const next=JSON.parse(JSON.stringify(state)),record=next.applied[key];
    if(c?.status==='done'||c?.status==='expired'){
     const ok=c.status==='done'&&c.ok;
     if(ok&&s.action==='cancel'){
      delete next.applied[key];
      const plan=cards.get(s.id);if(plan?.holiday)plan.dismissed=true;
     }else{
      record.status=ok?'done':'failed';
      record.message=c.status==='expired'?'指令已超时，请确认管理端已运行并刷新到最新版本后重试。':c.msg||'管理端已返回执行结果';
      if(!ok){const plan=cards.get(s.id);if(plan)delete plan.commandId;delete record.cancelCommandId;}
     }
     saveDispatch(next);
     toast(ok?(s.action==='cancel'?(s.holiday?'节假日预约已取消':'策略已撤销'):s.holiday?'节假日模式已预约':'策略指令已执行'):
      c.msg||'策略执行失败');
    }else if(Date.now()-s.appliedAt>60000){
     record.status='unknown';record.message='暂时无法取得执行结果，请恢复连接后查询，避免重复下达。';saveDispatch(next);
    }
   }
  }finally{polling=false;}
 }
 function updateHolidayReceipts(){
  for(const card of document.querySelectorAll('.so-holiday')){
   const plan=cards.get(card.dataset.soId);
   if(!plan||submitting.has(plan.plant.id))continue;
   const saved=savedPlan(plan);
   if(saved?.status==='done'&&card.querySelector('.so-holiday-state')?.textContent!==holidayReceipt(plan.holiday,plan.plant)+(saved.demo?'（演示）':''))
    render(card,plan);
  }
 }
 setInterval(()=>{void pollCommands();updateBackupReadiness();updateHolidayReceipts();},1500);
 function start(params,st=plants()[0],source='chat',planId=id()){
  close();chat();
  if(source!=='saved')clearConfirmation('已有新的策略请求，请确认新方案。');
  const result=M.solve(params,st);
  if(result.errors.length){addMsg('ai','请调整策略条件：'+result.errors.join('；'));return;}
  let original, monthlyCycleReduction, intro='已生成一份多目标充放电演示方案，请查看目标、约束和曲线。';
  if(params.mode==='profit'&&params.explicitSocRange){
   original=M.solve({...params,min:0,max:100},st);
   intro=`已为您生成个性化 AI 光储策略，在 SOC ${socRange(params.min,params.max)} 区间内实现收益最大化。策略调整前后对比如下。`;
  }else if(params.mode==='balanced'){
   const baseline=M.solve(M.defaults('profit'),st);
   const cycles=(baseline.throughput-result.throughput)*30/(2*result.cap);
   monthlyCycleReduction=Math.round(cycles*100)/100;
   intro='基于您当前的需求，建议将充放电策略调整为收益均衡偏好。';
  }else if(source==='proactive'){
   intro='小源建议：可先比较这份充放电方案，再决定是否采用。';
  }
  const row=addMsg('ai',intro), card=el('div','so-card');
  const plan={id:planId,plant:st,params,result,original,monthlyCycleReduction,source};
  if(source!=='saved')registerPlanConfirmation(plan);
  cards.set(plan.id,plan);
  row.querySelector('.bubble').append(card);
  render(card,plan);
  requestAnimationFrame(()=>row.scrollIntoView({block:'start',behavior:'smooth'}));
 }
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
   const st=record.plant||plants().find(p=>p.id===record.plantId)||{...plant(record.plantId),id:record.plantId,name:record.plantName};
   const holiday=record.holiday,demoLabel=record.demo?'（演示）':'';
   const holidayLabel=holiday&&record.status==='done'?holidayReceipt(holiday,st):null;
   const revoke=btn(holiday?'撤销预约':'撤销策略',()=>undo(record));
   revoke.disabled=record.status!=='done'||(!record.demo&&submitting.has(record.plantId))||holidayLabel==='已结束';
   if(holiday){
    card.append(el('strong','',record.plantName+' · 节假日模式'),
     el('p','',holidayDateText(holiday.date)+' 起 · '+holiday.days+' 天 · '+(holidayLabel||labels[record.status]||'待核实')+demoLabel),
     btn('查看方案',()=>showHoliday({id:record.id,plant:st,holiday})),revoke);
    if(record.status==='unknown')card.append(btn('查询执行结果',()=>pollCommands(true)));
    list.append(card);
    continue;
   }
   const summary=record.backup?n(record.backup.reserveKwh,2)+' 度 · '+backupWindowText(record.backup):
    'SOC '+record.params.min+'%–'+record.params.max+'%';
   card.append(el('strong','',record.plantName+' · '+(record.backup?'稳定供电策略':title(record.params))),
    el('p','',summary+' · '+(record.demo?'已生效（演示）':labels[record.status]||'待核实')),
    btn('查看方案',()=>record.backup?showBackupResult({id:record.id,plant:st,params:record.params,backup:record.backup,result:record.forecast}):start(record.params,st,'saved',record.id)),revoke);
   if(record.status==='unknown')card.append(btn('查询执行结果',()=>pollCommands(true)));
   list.append(card);
  }
 }
 function handle(q){
  if(/^(查看|打开)?(已下达的策略|我的策略|策略中心)[。！？?\s]*$/.test(q)){manageApplied();return true;}
  if(/^(查看|打开)?(多目标)?策略(优化|寻优|调优)?[。！？?\s]*$/.test(q)){workbench();return true;}
  const query=q.replace(/^针对「[^」]+」，/,'');
  const holiday=M.parseHoliday(query);
  const p=holiday?null:M.parse(query);if(!p&&!holiday)return false;
  const st=target(q);
  const scheduledBackup=p&&Object.hasOwn(p,'scheduledBackup');
  if(holiday||scheduledBackup||p?.mode==='balanced'){
   const named=/^针对「([^」]+)」/.exec(q);
   if(named&&named[1]!==st.name){clearConfirmation('请在核对电站后重新生成策略。');addMsg('ai','未找到指定电站，请核对电站名称后重新测算。');return true;}
  }
  if(holiday){startHoliday(holiday,st);return true;}
  p.criticalKw=p.requestedLoad??paramsFor(p.mode,st).criticalKw;
  if(scheduledBackup){
   startBackup(p,st);return true;
  }
  start(p,st);return true;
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
 global.StrategyDemo=Object.freeze({handle,handleConfirmation,registerConfirmation,submitConfirmation,clearConfirmation,restoreLegacy,open:workbench,manageApplied,fromReminder,renderOpportunity,optimize(pid){const st=plant(pid);start(paramsFor('arbitrage',st),st,'proactive');},optimizeBackup(pid,reserve=60){const st=plant(pid),p=paramsFor('backup',st);p.reserveSOC=reserve;start(p,st,'proactive');}});
 global.SolarReminders?.refresh();
})(globalThis);
