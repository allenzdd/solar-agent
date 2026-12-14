(function(global){
 'use strict';
 const presets={backup:{name:'备用电优先策略',income:10,life:15,reserve:75},life:{name:'电池寿命优先策略',income:20,life:65,reserve:15},balanced:{name:'收益均衡偏好',income:45,life:45,reserve:10},profit:{name:'收益优先策略',income:70,life:20,reserve:10},arbitrage:{name:'谷充峰放策略',income:80,life:15,reserve:5}};
 const cn=s=>/^\d+$/.test(s)?+s:({'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10}[s]);
 function defaults(mode='profit'){return {mode,min:mode==='balanced'?30:20,max:mode==='balanced'?70:80,reserveSOC:65,start:10,end:16,criticalKw:10,lowPrice:.3,normalPrice:.65,highPrice:1.2,exportPrice:.35,weights:{...presets[mode]},initialSOC:50};}
 function parse(q,base){
  q=String(q||'').normalize('NFKC');let mode;
  if(/停电|备用电|备电|保供/.test(q)&&/明天|策略|优化|调优|预留|多留|保障|设置/.test(q))mode='backup';
  else if(/收益均衡|电池寿命(?:更)?长|延长.*寿命/.test(q)&&!/寿命优先/.test(q))mode='balanced';
  else if(/电池寿命|寿命优先|延长.*寿命|寿命长|保护电池|保守充放电/.test(q))mode='life';
  else if(/谷充峰放|峰谷套利|削峰填谷|省钱策略|省钱机会/.test(q))mode='arbitrage';
  else if(/收益.*最优|收益优先|收益.*最大|收益.*优化|收益.*最高|最大(?:化)?收益/.test(q))mode='profit';
  else if(/多目标|策略寻优|策略.*调优|储能.*调优|充放电策略.*优化|(?:优化|调优).*(?:策略|充放电)/.test(q))mode=base?.mode||'profit';
  if(!mode)return null;const p={...defaults(mode),...(base?.mode===mode?base:{}),mode,weights:{...presets[mode]}};
  const range=/SOC[^\d\-−]{0,12}([-−]?\d+(?:\.\d+)?)\s*%?\s*[~\-—–至到]\s*([-−]?\d+(?:\.\d+)?)\s*%?/i.exec(q);
  if(range){
   p.min=Number(range[1].replace('−','-'));p.max=Number(range[2].replace('−','-'));
   // The simulated starting point may move within a new range; measured SOC is untouched.
   if(mode==='profit'){
    p.explicitSocRange=true;
    p.weights={income:100,life:0,reserve:0};
   }
   if((mode==='profit'||mode==='balanced')&&base?.initialSOC==null)p.initialSOC=Math.min(p.max,Math.max(p.min,p.initialSOC));
  }
  if(mode==='backup'){
   const h=/(?:^|[^\d:])(\d{1,2})(?:\s*(?::00|点|时))?\s*[~\-—–至到]\s*(\d{1,2})(?::00(?!\d)|[点时](?!半|\s*\d)|(?!(?:[:\d点时分]|半)))/.exec(q);
   if(h){p.start=+h[1];p.end=+h[2];}
   if(/明[天日]/.test(q)&&/停电/.test(q))p.scheduledBackup=!!h;
   const load=/(?:重要)?负载\s*(?:为|约|按)?\s*(\d+(?:\.\d+)?)\s*(?:kW\b|千瓦)/i.exec(q);
   if(load)p.requestedLoad=Number(load[1]);
   const r=/(?:备用|预留|备电)[^\d]{0,8}(\d{1,2})\s*%/.exec(q);if(r)p.reserveSOC=+r[1];
  }
  return p;
 }
 function parseHoliday(query){
  const q=String(query||'').normalize('NFKC').replace(/\s+/g,'');
  if(!/明[天日]/.test(q)||!/放假|节假日|假期节日|假期模式/.test(q)||
     /停电|不放假|取消|是否|是不是|查询|吗[?？。]*$/.test(q))return null;
  const count=/([0-9]+|[零一二两三四五六七八九十]+)天/.exec(q)?.[1];
  let days=count?cn(count):1;
  if(count?.includes('十')&&count!=='十'){
   const [tens,ones]=count.split('十');
   days=(tens?cn(tens):1)*10+(ones?cn(ones):0);
  }
  if(!(Number.isInteger(days)&&days>=1&&days<=30)||!count&&/半天|小时|星期|周|个月/.test(q))
   return {error:'请告诉我从明天起连续放假几天（1 到 30 天）。'};
  return {days};
 }
 function holidayDate(tz,utc,offset=0){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(utc);
  const date=Object.fromEntries(parts.map(part=>[part.type,Number(part.value)]));
  return new Date(Date.UTC(date.year,date.month-1,date.day+offset)).toISOString().slice(0,10);
 }
 function holidayReserve({batKwh,batKw,loadPeak,loadScale=1,eff,min,max}){
  if(![batKwh,batKw,loadPeak,loadScale,eff,min,max].every(Number.isFinite)||
     !(batKwh>0&&batKw>0&&loadPeak>0&&loadScale>0&&eff>0&&eff<=1&&min>=0&&max<=100&&max>min))return null;
  const hours=2;
  const capacity=Math.max(1,batKwh)*.9*eff*(max-min)/100;
  const cap=Math.floor(capacity*100+1e-8)/100;
  const normalLoad=loadPeak*loadScale*.4;
  // The holiday sample reduces the essential standby load by 25% over the same reserve window.
  const estimate=load=>Math.min(cap,round(Math.min(load,batKw)*hours));
  const normalReserveKwh=estimate(normalLoad),reserveKwh=estimate(normalLoad*.75);
  if(reserveKwh<=0)return null;
  return {normalReserveKwh,reserveKwh};
 }
 function planBackup({start,end,criticalKw},plant){
  if(!(Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&start<end&&end<=24))
   return {error:'请提供同一天的整点停电时段，结束时间须晚于开始时间。'};
  if(!(criticalKw>0&&criticalKw<=100000))return {error:'请提供有效的重要负载功率。'};
  const {batKwh,batKw,gridKw,soc,min,max,eff}=plant;
  if(plant.closed)return {error:'目标电站已关闭，请启动电站后重新测算。'};
  if(![batKwh,batKw,gridKw,soc,min,max,eff].every(Number.isFinite)||
     !(batKwh>0&&batKw>0&&gridKw>0&&eff>0&&eff<=1&&min>=0&&max<=100&&max>min))
   return {error:'缺少电站储能或并网参数，请等待仿真电站数据同步后重新测算。'};
  const cap=Math.max(1,batKwh)*.9, floor=cap*min/100, ceiling=cap*max/100;
  const initial=cap*Math.min(100,Math.max(0,soc))/100;
  const load=Array.from({length:24},(_,h)=>
   h>=start&&h<end?criticalKw:Math.max(0,(plant.loadPeak||criticalKw)*(.45+(h>=8&&h<18?.25:0)+(h>=17&&h<22?.22:0))));
  const headroom=h=>Math.max(0,Math.min(batKw,gridKw-load[h]));
  const possible=Math.min(ceiling,initial+load.slice(0,start).reduce((sum,_,h)=>sum+headroom(h)*eff,0));
  const needed=criticalKw*(end-start);
  const recommended=Math.ceil(needed*1.25*10-1e-8)/10;
  const reserveKwh=Math.min(recommended,Math.floor(Math.max(0,possible-floor)*eff*100+1e-8)/100);
  const target=floor+reserveKwh/eff;
  let energy=initial, delivered=0;
  const rows=load.map((demand,h)=>{
   const outage=h>=start&&h<end;
   const charge=h<start?Math.min(headroom(h),Math.max(0,target-energy)/eff):0;
   const discharge=outage?Math.min(demand,batKw,Math.max(0,energy-floor)*eff):0;
   energy+=charge*eff-discharge/eff;
   delivered+=discharge;
   return {hour:h,load:demand,batKw:discharge-charge,grid:outage?0:Math.min(gridKw,demand+charge),unserved:outage?demand-discharge:Math.max(0,demand-gridKw)};
  });
  return {rows,needed,recommended,reserveKwh,delivered,feasible:reserveKwh>0&&delivered>0};
 }
 function validate(p){const e=[];if(!presets[p.mode])e.push('请选择策略目标');if(!(p.min>=0&&p.max<=100&&p.min<p.max))e.push('SOC下限应小于上限，范围为0%至100%');if(!Number.isFinite(p.initialSOC)||p.initialSOC<p.min||p.initialSOC>p.max)e.push('演示初始SOC应位于工作区间内');if(!(p.lowPrice>=0&&p.normalPrice>=p.lowPrice&&p.highPrice>=p.normalPrice&&p.exportPrice>=0))e.push('请检查演示峰谷电价');if(p.mode==='backup'){if(!(Number.isInteger(p.start)&&Number.isInteger(p.end)&&p.start>=0&&p.end<=24&&p.start<p.end))e.push('停电时段应在0至24点内且结束晚于开始');if(!(p.reserveSOC>=p.min&&p.reserveSOC<=p.max))e.push('备用SOC目标应在工作区间内');if(!(p.criticalKw>0))e.push('重要负载功率应大于0');}const w=p.weights;if(!w||![w.income,w.life,w.reserve].every(v=>Number.isFinite(v)&&v>=0)||w.income+w.life+w.reserve<=0)e.push('至少设置一个目标权重');return e;}
 function weights(w){const total=w.income+w.life+w.reserve;return {income:w.income/total,life:w.life/total,reserve:w.reserve/total};}
 const round=(n,d=2)=>Math.round(n*10**d)/10**d;
 function percentWeights(w){const raw=weights(w),keys=['income','life','reserve'],out=Object.fromEntries(keys.map(k=>[k,Math.floor(raw[k]*100)]));let left=100-keys.reduce((n,k)=>n+out[k],0);keys.sort((a,b)=>(raw[b]*100-out[b])-(raw[a]*100-out[a]));for(let i=0;left>0;i++,left--)out[keys[i%3]]++;return out;}
 function simulate(p,plant,intensity){
  const cap=Math.max(1,plant.batKwh||215),limit=Math.max(.1,plant.batKw||100),pvCap=Math.max(0,plant.pvKwp||120),loadPeak=Math.max(1,plant.loadPeak||70),eff=.96;
  const minE=cap*p.min/100,maxE=cap*p.max/100,initial=cap*p.initialSOC/100;let energy=initial,throughput=0,cost=0,baseCost=0,unserved=0,reserveAtStart=null;
  const productionPeak=p.loadProfile ? Math.max(...p.loadProfile) : 0;
  const rows=[],soc=[{hour:0,value:p.initialSOC}];
  for(let h=0;h<24;h++){
   const outage=p.mode==='backup'&&h>=p.start&&h<p.end;
   if(h===p.start)reserveAtStart=energy/cap*100;
   const price=h<6||h>=22?p.lowPrice:h>=17&&h<21?p.highPrice:p.normalPrice;
   const pv=outage?0:Math.max(0,Math.sin((h+.5-6)/12*Math.PI))*pvCap*.62;
   const load=outage?p.criticalKw:p.loadProfile?.[h]??loadPeak*(.45+(h>=8&&h<18?.25:0)+(h>=17&&h<22?.22:0));
   const before=energy;let charge=0,discharge=0;
   const power=limit*intensity;
   if(outage){discharge=Math.min(power,Math.max(0,load-pv),Math.max(0,energy-minE)*eff);unserved+=Math.max(0,load-pv-discharge);}
   else{
    const backupBefore=p.mode==='backup'&&h<p.start;
    const targetSOC=backupBefore?p.reserveSOC:h>=22?p.initialSOC:p.mode==='life'?Math.min(p.max,p.initialSOC+15):p.max;
    const target=cap*targetSOC/100;
    if(pv>load){const ceiling=backupBefore?Math.min(maxE,target):maxE;charge=Math.min(pv-load,power,Math.max(0,ceiling-energy)/eff);}
    else if((h<6||h>=22||backupBefore&&energy<target)&&energy<target)charge=Math.min(power,(target-energy)/eff,(maxE-energy)/eff);
    else if((h>=17&&h<21)||(productionPeak>0&&h>=8&&h<22&&load>=productionPeak*.8))discharge=Math.min(power,load-pv,Math.max(0,energy-minE)*eff);
   }
   energy=Math.max(minE,Math.min(maxE,energy+charge*eff-discharge/eff));throughput+=Math.abs(energy-before);
   const grid=outage?0:load-pv+charge-discharge,baseline=outage?0:load-pv;
   cost+=grid>=0?grid*price:grid*p.exportPrice;baseCost+=baseline>=0?baseline*price:baseline*p.exportPrice;
   rows.push({hour:h,pv,load,price,charge,discharge,batKw:discharge-charge,grid,soc:energy/cap*100,outage});soc.push({hour:h+1,value:energy/cap*100});
  }
  const finalValue=(energy-initial)*p.lowPrice;
  return {rows,soc,cost,baseCost,saving:baseCost-cost+finalValue,throughput,cycles:throughput/(2*cap),unservedKwh:unserved,reserveAtStart,cap,powerLimit:limit,intensity,finalSOC:energy/cap*100};
 }
 function solve(p,plant){
  const errors=validate(p);
  if((p.explicitSocRange||p.mode==='balanced')&&p.max-p.min<5&&p.max>p.min)errors.push('SOC上下限至少相差5个百分点');
  if(errors.length)return {errors};const w=weights(p.weights),candidates=[.25,.5,.75,1].map(k=>simulate(p,plant,k));
  for(const c of candidates)c.score=c.saving*w.income-c.throughput*.2*w.life+(p.mode==='backup'?Math.min(c.reserveAtStart||0,p.reserveSOC)/100*c.cap*.5*w.reserve:0)-c.unservedKwh*10000;
  const best=candidates.sort((a,b)=>b.score-a.score)[0],baseline=simulate({...p,mode:'profit'},plant,1);
  return {...best,errors:[],params:p,weights:w,candidateCount:4,saving:round(best.saving),savingPercent:best.baseCost>0?round(best.saving/best.baseCost*100):0,cycles:round(best.cycles),cycleReduction:baseline.cycles>0?Math.max(0,round((1-best.cycles/baseline.cycles)*100)):0,reserveEnergy:round((p.reserveSOC-p.min)/100*best.cap*.96),coverageHours:round((p.reserveSOC-p.min)/100*best.cap*.96/Math.max(.1,p.criticalKw)),feasible:best.unservedKwh<.01&&(p.mode!=='backup'||best.reserveAtStart>=p.reserveSOC-.01),assumptions:['峰谷电价、光伏和负载均为演示假设，非实际电价或天气预测','初始SOC为演示边界内的假设值；不改变电站当前SOC','备电按停电期间光伏不供电保守测算；离网输出能力尚未核验']};
 }
 global.StrategyDemoModel=Object.freeze({presets,defaults,parse,parseHoliday,holidayDate,holidayReserve,planBackup,validate,solve,simulate,weights,percentWeights});
})(globalThis);
