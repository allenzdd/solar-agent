(function(){
 'use strict';
 const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const button=(text,fn,cls='')=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
 const finite=Number.isFinite,minute=60000,fmt=v=>finite(v)?Math.round(v*10)/10:'—';
 const time=t=>finite(t)?new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'暂无';
 function demo(){const utc=Date.now();return {demo:true,name:'山东济宁光储电站 · 演示样例',score:86,trend:[88,87,85,83,80,86],source:'固定演示样例 · 评分与历史趋势为设定值',temp:55,risk:{thresholdC:70,currentC:55,etaMinutes:45,rateCPerMinute:1/3,forecastUtc:utc+45*minute,points:[40,45,50,55].map((temperature,i)=>({utc:utc+(i-3)*15*minute,temperature}))},items:[{icon:'♨',title:'逆变器温度偏高',note:'55 ℃，持续升温，预计约 45 个仿真分钟触及 70 ℃',tag:'建议排查',tone:'warn',thermal:true},{icon:'▦',title:'3 号组串发电偏低',note:'相对同类组串低 12% · 演示样例',tag:'建议关注',tone:'warn',detail:'优先对比同朝向组串的发电和辐照条件，核查遮挡、积尘及告警。差异为演示设定。'},{icon:'▣',title:'储能电池健康良好',note:'SOH 96% · 演示样例',tag:'正常',tone:'ok',detail:'SOH 为固定演示值，不能由 SOC 推算。实际以设备的电池健康状态数据为准。'}]};}
 async function live(q){
  let plants = typeof SIMSTATE !== 'undefined' && SIMSTATE?.plants;
  if (!plants?.length) plants = (await WorkspaceClient.request('state',{signal:AbortSignal.timeout(8000)})).snapshot?.plants || [];
  const plant = plants.find(p=>q.includes('「'+p.name+'」')) || plants.find(p=>q.includes(p.name)||(p.city&&q.includes(p.city))) || plants.find(p=>p.name===xyScope) || plants[0];
  if (!plant) return {name:'电站健康诊断',source:'暂无可用电站快照',items:[],score:null};
  const result = await WorkspaceClient.request('data/plants/'+encodeURIComponent(plant.id)+'/health',{signal:AbortSignal.timeout(8000)});
  const report = result.results?.[0]?.data?.plants?.[0]?.simulationReport;
  if (!report) throw Error('电站健康报告暂不可用');
  return report;
 }
 function graph(values,labels,forecast=false){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 320 122');svg.setAttribute('role','img');svg.setAttribute('aria-label',forecast?'逆变器温度观测及外推趋势':'健康评分趋势');const low=Math.min(...values)-4,high=Math.max(...values)+4,x=i=>28+264*i/Math.max(1,values.length-1),y=v=>92-70*(v-low)/(high-low);const pts=values.map((v,i)=>`${x(i)},${y(v)}`);
  svg.innerHTML=`<path d="M28 25H292M28 56H292M28 92H292" stroke="var(--chart-grid)" fill="none"/><polyline points="${pts.slice(0,forecast?-1:pts.length).join(' ')}" fill="none" stroke="var(--chart-blue)" stroke-width="2.4"/>`+(forecast?`<path d="M${pts.at(-2)}L${pts.at(-1)}" stroke="var(--red)" stroke-width="2.4" stroke-dasharray="5 4" fill="none"/>`:'')+values.map((v,i)=>`<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="${forecast&&i===values.length-1?'var(--red)':'var(--chart-blue)'}"/><text x="${x(i)}" y="${y(v)-9}" text-anchor="middle" fill="var(--text-secondary)" font-size="10">${fmt(v)}</text><text x="${x(i)}" y="113" text-anchor="middle" fill="var(--chart-axis)" font-size="9">${labels[i]||''}</text>`).join('');return svg;
 }
 function thermal(d,box){box.append(el('h3','','逆变器温升预测'),el('p','',`当前温度：${finite(d.temp)?fmt(d.temp)+' ℃':'暂无有效观测'} · 演示阈值 70 ℃`));if(d.lastHot){const h=d.lastHot;box.append(el('strong','hd-alert','历史过热记录：'+fmt(h.risk.currentC)+' ℃'),el('p','hd-note',(h.status==='archived'?'已归档的演练，不代表当前仍过热。':h.status==='active'?'告警尚未恢复。':'已恢复的历史告警。')+' 仿真事件时间：'+time(h.simUtc)));}if(d.activeHot||d.snapshotHot||d.lastHot){box.append(el('h4','','处理建议'),el('p','','1. 在运维页面核对告警码与最新温度；若数据停更，先恢复数据同步。'),el('p','','2. 由运维人员检查通风、风扇、散热片积尘及负载变化，按设备维护规程处理。'),el('p','','3. 处理后持续观察温度是否回落；仍高温或反复告警时联系安装商复查。'));}const r=d.risk;if(r?.etaMinutes&&r.points?.length){const all=r.points.filter(p=>finite(p.temperature));const p=all.filter((_,i)=>i===0||i===all.length-1||i%Math.max(1,Math.ceil(all.length/5))===0).slice(-7);if(p.length)box.append(graph([...p.map(x=>x.temperature),r.thresholdC],p.map((_,i)=>i===p.length-1?'当前':i===0?'观测':'').concat('阈值'),true));box.append(el('strong','hd-alert',`若升温趋势持续，约 ${r.etaMinutes} 个仿真分钟后达到 ${r.thresholdC} ℃`),el('p','hd-note',`实线为${d.demo?'演示采样':'仿真观测'}，虚线为线性外推；不是已发生数据。`));}else box.append(el('p','hd-note',d.stale?'数据停更，暂不外推。':finite(d.temp)&&d.temp>=70?'最后观测已达到演示阈值，请优先排查。':'当前没有满足条件的温升预测记录；不代表不存在风险。'));box.append(el('p','','建议由运维人员检查通风、散热片积尘、风扇状态与负载变化；实际温度限值以设备规范为准。'));}
 function dialog(title,fill){const focus=document.activeElement,layer=el('section','hd-layer'),head=el('header'),body=el('div','hd-body');layer.setAttribute('role','dialog');layer.setAttribute('aria-modal','true');layer.setAttribute('aria-label',title);const close=()=>{layer.remove();focus?.focus();},x=button('关闭',close);head.append(el('strong','',title),x);layer.append(head,body);document.querySelector('.screen').append(layer);fill(body);x.focus();layer.onkeydown=e=>{if(e.key==='Escape')close();};}
 function showHealthReport(d){
  ReportReader.open('电站健康报告',body=>{
   const report=el('article','hr-report'),cover=el('header','hr-cover');
   cover.append(el('h2','',d.name),el('small','',d.archived?'历史记录评分':d.stale?'最后快照评分':'健康评分'),
    el('strong','',finite(d.score)?d.score+' / 100':'暂无评分'));
   if(d.stale)cover.append(el('p','','数据已停更，当前健康状态待确认。'));
   cover.append(el('small','',d.source));report.append(cover);
   function section(title){const card=el('section','hr-section');card.append(el('h3','',title));report.append(card);return card;}
   const metrics=section('关键指标'),grid=el('div','hr-grid');metrics.append(grid);
   for(const item of d.items){
    if(item.title.includes('历史'))continue;
    const entry=el('div');entry.append(el('small','',item.title),el('strong','',item.note));grid.append(entry);
   }
   if(!grid.childElementCount)metrics.append(el('p','','暂无指标记录'));
   const history=d.items.filter(item=>item.title.includes('历史'));
   if(history.length || d.lastHot){
    const events=section('历史告警');
    if(d.lastHot){const h=d.lastHot;events.append(el('strong','',fmt(h.risk.currentC)+' ℃ · '+(h.status==='active'?'告警尚未恢复':h.status==='archived'?'演练已归档':'告警已恢复')),el('p','',time(h.simUtc)+' · 仿真事件时间'));}
    else for(const item of history)events.append(el('p','',item.title+' · '+item.note.replace(' · 查看处理建议','')));
   }
   if(d.trend?.length)section('健康评分趋势').append(graph(d.trend,['5月','6月','7月','8月','9月','10月']));
   if(d.risk?.etaMinutes && !d.stale && !d.archived){
    const forecast=section('温升预测'),points=d.risk.points||[];
    if(points.length)forecast.append(graph([...points.slice(-5).map(p=>p.temperature),d.risk.thresholdC],points.slice(-5).map(()=> '').concat('预测'),true));
    forecast.append(el('p','','若升温趋势持续，预计约 '+d.risk.etaMinutes+' 个仿真分钟后触及 '+d.risk.thresholdC+' ℃。'));
   }
   const advice=section('建议优先处理');
   advice.append(el('p','',d.stale?'恢复数据同步，再核对最新温度和告警。':'核对最新温度、并网状态及仍在持续的告警。'));
   if(d.activeHot||d.snapshotHot||d.lastHot||d.risk)advice.append(el('p','','如过热持续或复现，由运维人员检查通风、风扇及散热片。'));
   if(d.rule)section('评分依据').append(el('p','',d.rule));
   body.append(report);
  });
 }
 function card(d,started){const row=addMsg('ai',''),box=el('div','hd-card'),score=el('div','hd-score'),ring=el('div','hd-ring');ring.style.setProperty('--score',(d.score??0)+'%');ring.append(el('strong','',d.score===null?'—':String(d.score)),el('small','','/100'));const info=el('div');info.append(el('strong','',d.caption??(d.score===null?'暂不评分':d.activeHot||d.snapshotHot?'逆变器过热，优先处理':d.stale?'最后快照评分':d.score>=85?'整体运行良好':'建议优先检查')),el('small','',d.scoreNote??(d.demo?'较上月 ↑ 6 分':d.stale?'数据停更 · 不代表当前健康度':'演示规则评分')));score.append(ring,info);box.append(el('h3','','电站健康度'),el('p','hd-note',d.name),el('p','hd-note',d.source),score,el('h4','','健康度趋势'));
  if(d.trend)box.append(graph(d.trend,['5月','6月','7月','8月','9月','10月']));else box.append(el('p','hd-note',d.trendNote||'暂无历史评分，未生成趋势曲线。'));
  box.append(el('h4','','风险与状态'));for(const item of d.items){const b=button('',()=>dialog(item.title,body=>item.thermal?thermal(d,body):body.append(el('p','',item.detail||item.note))),'hd-item'),text=el('span');text.append(el('strong','',item.title),el('small','',item.note));b.append(el('span','hd-icon',item.icon),text,el('span','hd-tag '+item.tone,item.tag+' ›'));box.append(b);}
  box.append(button('查看完整健康报告 ›',()=>showHealthReport(d), 'hd-primary'));row.querySelector('.bubble').append(box);globalThis.ChatHistory?.rememberHealth(row,d);if(started===undefined)return row;showAnswerTime(row,started);convo.history.push({role:'assistant',content:`${d.name}：${d.source}；健康评分 ${d.score??'暂无'}。${d.items.map(i=>i.title+'：'+i.note).join('；')}`});}
 async function run(q,isDemo){const started=performance.now();openXY();document.getElementById('xy-intro').classList.add('hide');document.getElementById('xy-chat').classList.add('on');const id=convoId;if(isDemo){card(demo(),started);return;}const loading=addMsg('ai','正在读取电站健康数据…');try{const d=await live(q);if(id===convoId){loading.remove();card(d,started);}}catch{if(id===convoId)setBubbleText(loading,'暂时无法读取电站数据，可以输入“演示电站健康诊断”查看样例。');}}
 const menu=el('a','','◉ 电站健康诊断演示 ›');menu.href='#health';menu.setAttribute('role','menuitem');menu.onclick=e=>{e.preventDefault();closeAppMenu();void run('',true);};document.getElementById('app-more-menu')?.append(menu);
 // Older transcripts retained the card's headings and text but removed its buttons and classes.
 function recoverLegacy(bubble){
   const title=bubble.querySelector('h3');
   if(title?.textContent.trim()!=='电站健康度')return false;
   const box=title.parentElement;
   const [name,source,scoreBox]=[...box.children].slice(1,4);
   const headings=[...box.querySelectorAll('h4')];
   const risk= headings.find(h=>h.textContent.trim()==='风险与状态');
   if(!name||!source||!scoreBox||!risk)return false;
   const scoreText=scoreBox.querySelector('strong')?.textContent.trim();
   const score=/^\d{1,3}$/.test(scoreText)?Number(scoreText):null;
   const items=[];
   for(let icon=risk.nextElementSibling;icon;){
     const description=icon.nextElementSibling,tag=description?.nextElementSibling;
     if(!description?.querySelector('strong')||!tag)break;
     items.push({icon:icon.textContent,title:description.querySelector('strong').textContent,
       note:description.querySelector('small')?.textContent||'',tag:tag.textContent.replace(/\s*›$/,'')});
     icon=tag.nextElementSibling;
   }
   const trendNote=headings.find(h=>h.textContent.trim()==='健康度趋势')?.nextElementSibling;
   const data={archived:true,name:name.textContent,source:source.textContent,score,items,
     caption:scoreBox.children[1]?.querySelector('strong')?.textContent,
     scoreNote:scoreBox.children[1]?.querySelector('small')?.textContent,
     trendNote:trendNote?.matches('p')?trendNote.textContent:'原记录未保存趋势曲线数据'};
   card(data);
   return true;
 }
 function recoverText(text){
   const lines=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
   const trend=lines.indexOf('健康度趋势'),risk=lines.indexOf('风险与状态');
   if(lines[0]!=='电站健康度'||trend<2||risk<=trend)return false;
   const row=addMsg('ai',''),box=el('div','hd-card');
   box.append(el('h3','',lines[0]));
   for(const line of lines.slice(1,trend))box.append(el('p','hd-note',line));
   for(const [heading,values] of [[lines[trend],lines.slice(trend+1,risk)],[lines[risk],lines.slice(risk+1)]]){
     box.append(el('h4','',heading));
     for(const line of values.filter(line=>!/^查看完整健康报告/.test(line)))box.append(el('p','',line));
   }
   box.append(button('查看完整健康报告 ›',()=>ReportReader.open('电站健康报告',body=>{
     const saved=box.cloneNode(true);saved.querySelector('button')?.remove();body.append(saved);
   }),'hd-primary'));
   row.querySelector('.bubble').append(box);
   return true;
 }
 globalThis.HealthDemo={restore:card,recoverLegacy,recoverText,handle(q){if(!/健康度|健康诊断|健康报告|电站.*健康|逆变器.*(预测|预估|温升趋势|过热风险)|预测.*逆变器/.test(q))return false;void run(q,/演示|demo/i.test(q));return true;}};
})();
